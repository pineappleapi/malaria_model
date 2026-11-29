"""HTTP contracts for the simulation, comparison and sensitivity endpoints."""

from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel, ConfigDict, Field, PrivateAttr, StrictBool, ValidationError,
    ValidationInfo, field_validator, model_validator,
)
from pydantic_core import PydanticCustomError

from malaria_sim.params import Number, Params


class APIModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class RunMeta(APIModel):
    params: Params
    engine_version: str


class RunMetrics(APIModel):
    """Paper §3.6 summary. A population share is null when its denominator is zero."""

    final_H: float
    final_S: float
    final_I: float
    final_Rm: float
    final_HM: float
    final_IM: float
    final_N: float
    final_M: float
    final_H_share: float | None
    final_S_share: float | None
    final_I_share: float | None
    final_Rm_share: float | None
    final_IM_share: float | None
    J: float
    peak_S: float
    peak_day: int
    relapses: float
    births: float
    natural_deaths: float
    malaria_deaths: float
    total_deaths: float
    clip_mass: float
    max_human_balance_residual: float
    max_mosquito_balance_residual: float
    net_count: int
    net_cost: float
    warnings: list[str]


class RunResponse(APIModel):
    meta: RunMeta
    days: list[int] = Field(description="Days 0 through T, inclusive.")
    series: dict[str, list[float]] = Field(description="Daily engine columns aligned with days.")
    metrics: RunMetrics
    warnings: list[str]


class CompareRequest(APIModel):
    scenario: Params
    reference: Params = Field(description="Reference scenario with the same horizon T.")

    @field_validator("reference")
    @classmethod
    def _same_horizon(cls, reference: Params, info: ValidationInfo) -> Params:
        scenario = info.data.get("scenario")
        if scenario is not None and reference.T != scenario.T:
            raise ValueError("Scenario and reference must use the same horizon T.")
        return reference


class CompareResponse(APIModel):
    scenario: RunResponse
    reference: RunResponse
    delta: dict[str, float | None]
    infections_averted: float
    cost_per_infection_averted: float | None


SweepParameter = Literal["beta", "kappa", "q", "c", "p"]
MAX_SWEEP_VALUES = 64
MAX_SWEEP_STEPS = 2_000_000
MAX_TRAJECTORY_ROWS = 60_000


class SensitivityRequest(APIModel):
    """Apply a one-at-a-time sweep to a single validated base scenario."""

    base: Params
    param: SweepParameter = Field(description="q and p require relapse. c requires bed nets.")
    include_series: StrictBool = Field(default=False, description="Include a full run for each value.")
    values: Annotated[list[Number], Field(
        min_length=1, max_length=MAX_SWEEP_VALUES,
        description=(
            f"Values are evaluated in input order. A sweep allows up to {MAX_SWEEP_STEPS:,} "
            f"Euler steps in total. With full series, the combined output is limited to "
            f"{MAX_TRAJECTORY_ROWS:,} daily rows, counting day zero for each value."
        ),
    )]
    _scenarios: tuple[Params, ...] = PrivateAttr()

    @field_validator("param")
    @classmethod
    def _active_parameter(cls, param: SweepParameter, info: ValidationInfo) -> SweepParameter:
        base = info.data.get("base")
        if base is not None:
            if param in ("q", "p") and not base.relapse:
                raise ValueError(f"Enable relapse in base to sweep {param}.")
            if param == "c" and not base.nets:
                raise ValueError("Enable bed nets in base to sweep c.")
        return param

    @field_validator("values")
    @classmethod
    def _check_workload(cls, values: list[float], info: ValidationInfo) -> list[float]:
        base = info.data.get("base")
        if base is not None:
            if len(values) * base.T * round(1 / base.dt) > MAX_SWEEP_STEPS:
                raise ValueError(f"The sweep exceeds {MAX_SWEEP_STEPS:,} Euler steps.")
            if info.data.get("include_series") and len(values) * (base.T + 1) > MAX_TRAJECTORY_ROWS:
                raise ValueError(f"The full series exceed {MAX_TRAJECTORY_ROWS:,} daily rows.")
        return values

    @model_validator(mode="after")
    def _prepare_scenarios(self) -> Self:
        base = self.base.model_dump()
        scenarios = []
        errors = []
        for index, value in enumerate(self.values):
            try:
                scenarios.append(Params.model_validate({**base, self.param: value}))
            except ValidationError as exc:
                for error in exc.errors(include_url=False):
                    errors.append({
                        "type": PydanticCustomError(error["type"], error["msg"]),
                        "loc": ("values", index), "input": value,
                    })
        if errors:
            raise ValidationError.from_exception_data(type(self).__name__, errors)
        self._scenarios = tuple(scenarios)
        return self

    @property
    def scenarios(self) -> tuple[Params, ...]:
        """Each fully validated run, in the same order as values."""
        return self._scenarios


class SensitivityResult(APIModel):
    value: float
    metrics: RunMetrics
    trajectory: RunResponse | None = None


class SensitivityResponse(APIModel):
    param: SweepParameter
    results: list[SensitivityResult]
