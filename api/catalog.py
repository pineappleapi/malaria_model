"""Parameter metadata and named scenarios for the simulator's input form."""

from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel

from malaria_sim.params import ALLOWED_STEPS, PRESETS, Params


router = APIRouter()


@dataclass(frozen=True)
class FieldMetadata:
    """Inclusive bounds, choices and integer rules apply when constraints_when is on.

    A null constraints_when means these rules always apply to supplied values.
    A field with derived_from accepts null to use the engine's linked value.
    """

    group: str
    unit: str
    help: str
    minimum: float | None = None
    maximum: float | None = None
    constraints_when: Literal["relapse", "seasonality", "nets"] | None = None
    choices: tuple[str | float, ...] | None = None
    integer: bool = False
    derived_from: str | None = None


class ResolvedDefaults(BaseModel):
    """Values of the linked inputs with the default scenario."""

    gamma: float
    e_untreated: float


class DefaultsResponse(BaseModel):
    """Editable defaults, field metadata and the current values of linked defaults."""

    params: Params
    fields: dict[str, FieldMetadata]
    resolved_defaults: ResolvedDefaults


class PresetResponse(BaseModel):
    """A named scenario with its complete, reusable simulation inputs."""

    id: str
    label: str
    params: Params


@router.get("/linked-values")
def get_linked_values(
    alpha: Annotated[float, Query(ge=0, le=1, allow_inf_nan=False)],
    e_itn: Annotated[float, Query(ge=0, le=1, allow_inf_nan=False)],
) -> ResolvedDefaults:
    """Preview linked form inputs using the same paper §§3.2, 3.5 engine properties as a run."""
    params = Params(alpha=alpha, e_itn=e_itn)
    return ResolvedDefaults(gamma=params.recovery_rate, e_untreated=params.untreated_efficacy)


_FIELDS = {
    "relapse": FieldMetadata("extensions", "switch", "Include remission and relapse."),
    "seasonality": FieldMetadata("extensions", "switch", "Vary mosquito birth and death rates over the year."),
    "nets": FieldMetadata("extensions", "switch", "Include bed-net protection and purchase costs."),
    "H0": FieldMetadata(
        "population", "people", "Healthy people on day zero. The total initial human population must be positive.",
        0, 1_000_000,
    ),
    "S0": FieldMetadata("population", "people", "Sick people on day zero.", 0, 1_000_000),
    "I0": FieldMetadata("population", "people", "Immune people on day zero.", 0, 1_000_000),
    "Rm0": FieldMetadata(
        "population", "people", "People in remission on day zero. They count toward the population when relapse is on.",
        0, 1_000_000,
    ),
    "HM0": FieldMetadata("population", "mosquitoes", "Healthy mosquitoes on day zero.", 0, 1_000_000),
    "IM0": FieldMetadata("population", "mosquitoes", "Infected mosquitoes on day zero.", 0, 1_000_000),
    "b": FieldMetadata("human rates", "per day", "Human birth rate per person.", 0, 1),
    "mu": FieldMetadata("human rates", "per day", "Natural death rate for every human compartment.", 0, 1),
    "alpha": FieldMetadata("human rates", "per day", "Malaria death rate among sick people.", 0, 1),
    "gamma": FieldMetadata(
        "human rates", "per day", "Recovery rate among sick people. Null links recovery to the malaria death rate.",
        0, 1, derived_from="alpha",
    ),
    "kappa": FieldMetadata("human rates", "per day", "Rate at which sick people acquire immunity.", 0, 1),
    "beta": FieldMetadata("transmission", "per day", "Transmission coefficient before bed-net protection.", 0, 5),
    "bm": FieldMetadata("mosquito rates", "per day", "Mosquito birth rate when seasonality is off.", 0, 1),
    "dm": FieldMetadata("mosquito rates", "per day", "Mosquito death rate when seasonality is off.", 0, 1),
    "q": FieldMetadata(
        "relapse", "per day", "Assumed rate at which people leave remission.", 0, 1, constraints_when="relapse",
    ),
    "p": FieldMetadata(
        "relapse", "fraction", "Share of people leaving remission who relapse.", 0, 1, constraints_when="relapse",
    ),
    "bm_max": FieldMetadata(
        "seasonality", "per day", "Peak seasonal mosquito birth rate.", 0, 1, constraints_when="seasonality",
    ),
    "dm_max": FieldMetadata(
        "seasonality", "per day", "Peak seasonal mosquito death rate.", 0, 1, constraints_when="seasonality",
    ),
    "phase_day": FieldMetadata("seasonality", "days", "Day of peak mosquito birth and death rates in the annual cycle."),
    "net_type": FieldMetadata(
        "nets", "category", "Select insecticide-treated or untreated bed nets.",
        constraints_when="nets", choices=("ITN", "untreated"),
    ),
    "e_itn": FieldMetadata(
        "nets", "fraction", "Fractional reduction in transmission for people using insecticide-treated nets.",
        0, 1, constraints_when="nets",
    ),
    "e_untreated": FieldMetadata(
        "nets", "fraction",
        "Null links untreated efficacy to treated efficacy. With nets on, untreated efficacy must be lower than "
        "treated efficacy. Selecting untreated nets also requires a nonnegative linked value.",
        0, 1, constraints_when="nets", derived_from="e_itn",
    ),
    "c": FieldMetadata(
        "nets", "fraction", "Assumed share of people covered by and using the selected net.",
        0, 1, constraints_when="nets",
    ),
    "h": FieldMetadata(
        "nets", "people per household", "Assumed average household size for the net purchase estimate.",
        1, 20, constraints_when="nets",
    ),
    "k": FieldMetadata(
        "nets", "people per net", "Number of people sharing one net.",
        1, 6, constraints_when="nets", integer=True,
    ),
    "u_itn": FieldMetadata(
        "nets", "USD per net", "Assumed purchase price of one insecticide-treated net.",
        0, 1_000, constraints_when="nets",
    ),
    "u_unt": FieldMetadata(
        "nets", "USD per net", "Assumed purchase price of one untreated net.",
        0, 1_000, constraints_when="nets",
    ),
    "T": FieldMetadata("simulation", "days", "Number of whole days to simulate.", 1, 20_000, integer=True),
    "dt": FieldMetadata(
        "simulation", "days", "Length of one integration step. A simulation can have up to 2,000,000 steps.",
        choices=ALLOWED_STEPS,
    ),
}

_PRESET_LABELS = {
    "basic_200": "Basic · 200 days",
    "basic_2000": "Basic · 2,000 days",
    "basic_11500": "Basic · 11,500 days",
    "relapse_2000": "Relapse · 2,000 days",
    "season_2000": "Seasonal · 2,000 days",
    "itn60_2000": "ITN 60% · 2,000 days",
    "itn100_2000": "ITN 100% · 2,000 days",
    "untreated60_2000": "Untreated nets 60%",
    "combined_2000": "All extensions",
}


@router.get("/defaults")
def get_defaults() -> DefaultsResponse:
    """Return the engine defaults and the input controls for each parameter."""
    params = Params()
    return DefaultsResponse(
        params=params,
        fields=_FIELDS,
        resolved_defaults=ResolvedDefaults(gamma=params.recovery_rate, e_untreated=params.untreated_efficacy),
    )


@router.get("/presets")
def get_presets() -> list[PresetResponse]:
    """List the paper scenarios in the engine's presentation order."""
    return [PresetResponse(id=name, label=_PRESET_LABELS[name], params=params) for name, params in PRESETS.items()]
