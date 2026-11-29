"""Scenario inputs from paper §§3.2–3.5 and validation from PLAN §5."""

from types import MappingProxyType
from typing import Annotated, TypeVar

from pydantic import (
    AfterValidator, BaseModel, BeforeValidator, ConfigDict, StrictBool,
    ValidationError, ValidationInfo, field_validator, model_validator,
)
from pydantic_core import PydanticCustomError


def _number_input(value: object) -> object:
    """Keep JSON switches distinct from the numeric inputs in paper §3.2."""
    if isinstance(value, bool):
        raise ValueError("Enter a number.")
    return value


Number = Annotated[float, BeforeValidator(_number_input)]
Integer = Annotated[int, BeforeValidator(_number_input)]
ALLOWED_STEPS = (1.0, 0.5, 0.25, 0.1, 0.05, 0.01)
_Numeric = TypeVar("_Numeric", int, float)


def _interval(lower: float, upper: float, message: str, switch: str | None = None) -> AfterValidator:
    """Check a paper §3.2–3.5 parameter against its active PLAN §5 interval."""
    def validate(value: _Numeric, info: ValidationInfo) -> _Numeric:
        """Apply this PLAN §5 range after parsing a finite number (paper §3.2)."""
        if (switch is None or info.data.get(switch)) and not lower <= value <= upper:
            raise PydanticCustomError("parameter_range", message)
        return value

    return AfterValidator(validate)


Stock = Annotated[Number, _interval(0, 1_000_000, "Must be between 0 and 1,000,000.")]
_RATE_MESSAGE = "Daily rate must be between 0 and 1."
DailyRate = Annotated[Number, _interval(0, 1, _RATE_MESSAGE)]
RelapseRate = Annotated[Number, _interval(0, 1, _RATE_MESSAGE, "relapse")]
SeasonalRate = Annotated[Number, _interval(0, 1, _RATE_MESSAGE, "seasonality")]
NetFraction = Annotated[Number, _interval(0, 1, "Must be between 0 and 1.", "nets")]
NetPrice = Annotated[Number, _interval(0, 1_000, "Net price must be between 0 and 1,000.", "nets")]


def _linked_efficacy(e_itn: float) -> float:
    """Untreated reduction given the 39% relative ITN reduction in paper §3.5."""
    return 1 - (1 - e_itn) / (1 - 0.39)


class Params(BaseModel):
    """Immutable input for one run of the model in paper §§3.2–3.6.

    A null gamma or e_untreated keeps its link to alpha or e_itn, respectively.
    Fields are ordered so field-level validators can see their dependencies.
    """

    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False, validate_default=True)

    relapse: StrictBool = False
    seasonality: StrictBool = False
    nets: StrictBool = False

    H0: Stock = 499.0
    S0: Stock = 1.0
    I0: Stock = 0.0
    Rm0: Stock = 0.0
    HM0: Stock = 1000.0
    IM0: Stock = 0.0

    b: DailyRate = 0.000092
    mu: DailyRate = 0.00001945
    alpha: DailyRate = 0.00016123
    gamma: DailyRate | None = None
    kappa: DailyRate = 0.01
    beta: Annotated[Number, _interval(0, 5, "Transmission coefficient must be between 0 and 5.")] = 0.24
    bm: DailyRate = 0.01
    dm: DailyRate = 0.011

    q: RelapseRate = 1 / 30
    p: Annotated[Number, _interval(0, 1, "Must be between 0 and 1.", "relapse")] = 0.17
    bm_max: SeasonalRate = 0.02
    dm_max: SeasonalRate = 0.022
    phase_day: Number = 0.0

    net_type: str = "ITN"
    e_itn: NetFraction = 0.5
    e_untreated: NetFraction | None = None
    c: NetFraction = 1.0
    h: Annotated[Number, _interval(1, 20, "Household size must be between 1 and 20.", "nets")] = 3.6
    # Allow an out-of-range or fractional draft value while nets are disabled.
    k: Number = 2
    u_itn: NetPrice = 3.5
    u_unt: NetPrice = 2.5

    T: Annotated[Integer, _interval(1, 20_000, "Horizon must be 1–20,000 days.")] = 200
    dt: Number = 1.0

    @field_validator("net_type")
    @classmethod
    def _net_choice(cls, value: str, info: ValidationInfo) -> str:
        """Select one of the two active net interventions in paper §3.5."""
        if info.data.get("nets") and value not in ("ITN", "untreated"):
            raise ValueError("Choose ITN or untreated.")
        return value

    @field_validator("k")
    @classmethod
    def _people_per_net(cls, value: float, info: ValidationInfo) -> int | float:
        """Check net capacity used by the cost formula in paper §3.5."""
        if info.data.get("nets") and (not 1 <= value <= 6 or not value.is_integer()):
            raise ValueError("People per net must be an integer from 1 to 6.")
        return int(value) if value.is_integer() else value

    @field_validator("dt")
    @classmethod
    def _step_size(cls, value: float, info: ValidationInfo) -> float:
        """Validate the Euler sub-step and computation budget (paper §3.6, PLAN §5)."""
        if value not in ALLOWED_STEPS:
            raise ValueError("Choose a step of 1, 0.5, 0.25, 0.1, 0.05, or 0.01 days.")
        if "T" in info.data and info.data["T"] * round(1 / value) > 2_000_000:
            raise ValueError("The horizon and step exceed 2,000,000 steps.")
        return value

    @model_validator(mode="after")
    def _check_relationships(self) -> "Params":
        """Attribute cross-field constraints to editable inputs (paper §§3.2, 3.5)."""
        errors = []
        if self.initial_humans == 0:
            errors.append(("H0", "The village needs at least one person."))
        if self.nets:
            field = "e_itn" if self.e_untreated is None else "e_untreated"
            if self.untreated_efficacy >= self.e_itn:
                errors.append((field, "Untreated efficacy must be lower than ITN efficacy."))
            elif self.net_type == "untreated" and self.untreated_efficacy < 0:
                errors.append((field, "This ITN efficacy gives a negative untreated efficacy."))
        if errors:
            raise ValidationError.from_exception_data(type(self).__name__, [
                {"loc": (field,), "input": getattr(self, field),
                 "type": PydanticCustomError("parameter_relationship", message)}
                for field, message in errors
            ])
        return self

    @property
    def initial_humans(self) -> float:
        """Total initial human stocks, including active remission (paper §3.2)."""
        return self.H0 + self.S0 + self.I0 + (self.Rm0 if self.relapse else 0.0)

    @property
    def recovery_rate(self) -> float:
        """Use the supplied γ = 1 − α convention unless unlocked (paper §3.2)."""
        return 1 - self.alpha if self.gamma is None else self.gamma

    @property
    def untreated_efficacy(self) -> float:
        """Get the relative-risk-derived or explicit untreated efficacy (paper §3.5)."""
        return _linked_efficacy(self.e_itn) if self.e_untreated is None else self.e_untreated

    def warnings(self) -> list[str]:
        """Flag initial sources and Euler sick outflow (paper §§3.3, 3.6; PLAN §5)."""
        messages = []
        if self.HM0 + self.IM0 == 0:
            messages.append("No mosquitoes — no transmission will occur.")
        remission_source = self.relapse and self.Rm0 > 0 and self.p > 0 and self.q > 0
        if self.S0 == 0 and self.IM0 == 0 and not remission_source:
            messages.append("No infection source — the disease cannot start.")
        if self.dt == 1 and self.recovery_rate + self.kappa + self.alpha + self.mu > 1:
            messages.append("Sick outflow exceeds 100%/day; values may be clipped. Consider Δt = 0.1.")
        return messages


PRESETS = MappingProxyType({
    "basic_200": Params(),
    "basic_2000": Params(T=2000),
    "basic_11500": Params(T=11500),
    "relapse_2000": Params(T=2000, relapse=True),
    "season_2000": Params(T=2000, seasonality=True),
    "itn60_2000": Params(T=2000, nets=True, c=0.6),
    "itn100_2000": Params(T=2000, nets=True, c=1.0),
    "untreated60_2000": Params(T=2000, nets=True, net_type="untreated", c=0.6),
    "combined_2000": Params(T=2000, relapse=True, seasonality=True, nets=True, c=0.6),
})


def get_preset(name: str) -> Params:
    """Look up the paper §§3.2–3.6 scenario inputs specified in PLAN §3.1."""
    try:
        return PRESETS[name]
    except KeyError:
        raise ValueError(f"Unknown preset {name!r}. Choose from {', '.join(PRESETS)}.") from None
