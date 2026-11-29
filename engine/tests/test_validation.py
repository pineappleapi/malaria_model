"""T16 verifies PLAN §5 through a test-only HTTP boundary."""

import asyncio

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from malaria_sim.params import ALLOWED_STEPS, PRESETS, Params, get_preset


@pytest.fixture(scope="module")
def post_params():
    """Expose the actual engine schema to FastAPI without shipping a P1 API."""
    app = FastAPI()

    @app.post("/parameters")
    def validate(params: Params):
        return params.model_dump()

    async def submit(payload):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            return await client.post("/parameters", json=payload)

    def post(payload):
        return asyncio.run(submit(payload))

    return post


INVALID_CASES = [
    *[({field: value}, field) for field in ("H0", "S0", "I0", "Rm0", "HM0", "IM0")
      for value in (-0.1, 1_000_001)],
    ({"H0": 0, "S0": 0}, "H0"),
    ({"H0": 0, "S0": 0, "Rm0": 3, "relapse": False}, "H0"),
    *[({field: value}, field) for field in ("b", "mu", "alpha", "gamma", "kappa", "bm", "dm")
      for value in (-0.01, 1.01)],
    ({"beta": -0.01}, "beta"),
    ({"beta": 5.01}, "beta"),
    *[({"relapse": True, field: value}, field) for field in ("q", "p") for value in (-0.01, 1.01)],
    *[({"seasonality": True, field: value}, field) for field in ("bm_max", "dm_max")
      for value in (-0.01, 1.01)],
    *[({"nets": True, field: value}, field) for field in ("c", "e_itn", "e_untreated")
      for value in (-0.01, 1.01)],
    ({"nets": True, "net_type": "other"}, "net_type"),
    ({"nets": True, "e_itn": 1}, "e_itn"),
    ({"nets": True, "e_itn": 0.2, "net_type": "untreated"}, "e_itn"),
    ({"nets": True, "e_itn": 0.5, "e_untreated": 0.5}, "e_untreated"),
    ({"nets": True, "e_itn": 0.5, "e_untreated": 0.6}, "e_untreated"),
    *[({"nets": True, "h": value}, "h") for value in (0.99, 20.01)],
    *[({"nets": True, "k": value}, "k") for value in (0, 1.5, 7)],
    *[({"nets": True, field: value}, field) for field in ("u_itn", "u_unt")
      for value in (-0.01, 1000.01)],
    *[({"T": value}, "T") for value in (0, 1.5, 20_001)],
    *[({"dt": value}, "dt") for value in (0, -1, 0.2, 2)],
    *[({"b": value}, "b") for value in ("", "  ", "NaN", "-Inf", "+Inf", "9,2e-5", True)],
    ({"seasonality": True, "phase_day": "NaN"}, "phase_day"),
]


@pytest.mark.parametrize("overrides, field", INVALID_CASES)
def test_t16_invalid_input_points_to_field(post_params, overrides, field):
    """The request receives HTTP 422 with an error on the editable field."""
    response = post_params(overrides)
    assert response.status_code == 422
    assert ["body", field] in [error["loc"] for error in response.json()["detail"]]


@pytest.mark.parametrize(("payload", "message"), [
    ({"H0": -1}, "Must be between 0 and 1,000,000."),
    ({"H0": 0, "S0": 0}, "The village needs at least one person."),
    ({"mu": 2}, "Daily rate must be between 0 and 1."),
    ({"T": 20_001}, "Horizon must be 1–20,000 days."),
])
def test_t16_specified_messages(post_params, payload, message):
    assert post_params(payload).json()["detail"][0]["msg"] == message


def test_t16_valid_boundaries_and_number_formats(post_params):
    response = post_params({
        "H0": 0, "S0": 0, "I0": 0, "Rm0": 0.5, "HM0": 1_000_000, "IM0": 0,
        "relapse": True, "seasonality": True, "nets": True,
        "b": "9.2e-5", "mu": "0.00001945", "gamma": 0, "kappa": 1,
        "beta": 5, "p": 1, "q": 0, "bm_max": 0, "dm_max": 1,
        "e_itn": 1, "e_untreated": 0, "c": 1, "h": 20, "k": 6,
        "u_itn": 1000, "u_unt": 0, "T": 20_000, "dt": 0.01,
    })
    assert response.status_code == 200
    payload = response.json()
    assert payload["b"] == 0.000092 and payload["mu"] == 0.00001945
    assert payload["T"] / payload["dt"] == 2_000_000
    for dt in ALLOWED_STEPS:
        assert Params(dt=dt).dt == dt


def test_t16_inactive_extension_settings_round_trip(post_params):
    params = Params(q=-1, p=2, bm_max=-1, dm_max=2, phase_day=10.5, net_type="draft",
                    c=-1, e_itn=3, e_untreated=2, h=0, k=2.5, u_itn=-1, u_unt=1001)
    assert Params.model_validate_json(params.model_dump_json()) == params
    for switch in ("relapse", "seasonality", "nets"):
        response = post_params({**params.model_dump(), switch: True})
        assert response.status_code == 422
    assert params.k == 2.5 and params.e_untreated == 2 and params.q == -1


def test_linked_parameters_survive_json_round_trip():
    for alpha in (0, 0.1, 1):
        params = Params(alpha=alpha, nets=True, e_itn=0.6)
        assert params.recovery_rate == 1 - alpha
        assert params.untreated_efficacy == pytest.approx(1 - 0.4 / 0.61)
        assert Params.model_validate_json(params.model_dump_json()) == params
    params = Params(alpha=0.1, gamma=0, nets=True, e_itn=0.7, e_untreated=0)
    assert params.recovery_rate == 0 and params.untreated_efficacy == 0


def test_t16_warnings_allow_run_and_respect_active_remission():
    outflow = "Sick outflow exceeds 100%/day; values may be clipped. Consider Δt = 0.1."
    no_mosquitoes = "No mosquitoes — no transmission will occur."
    no_source = "No infection source — the disease cannot start."
    assert Params().warnings() == [outflow]
    assert Params(dt=0.1).warnings() == []
    assert Params(gamma=0).warnings() == []
    assert Params(S0=0, HM0=0).warnings() == [no_mosquitoes, no_source, outflow]
    assert no_source not in Params(S0=0, Rm0=1, relapse=True).warnings()
    assert no_source in Params(S0=0, Rm0=1, relapse=True, p=0).warnings()
    assert Params(Rm0=10).initial_humans == 500
    assert Params(Rm0=10, relapse=True).initial_humans == 510


def test_presets_match_the_paper_scenarios():
    assert get_preset("basic_200") == Params()
    assert get_preset("basic_2000") == Params(T=2000)
    assert get_preset("basic_11500") == Params(T=11500)
    assert get_preset("relapse_2000") == Params(T=2000, relapse=True)
    assert get_preset("season_2000") == Params(T=2000, seasonality=True)
    assert get_preset("itn60_2000") == Params(T=2000, nets=True, c=0.6)
    assert get_preset("itn100_2000") == Params(T=2000, nets=True, c=1)
    assert get_preset("untreated60_2000") == Params(T=2000, nets=True, c=0.6, net_type="untreated")
    assert get_preset("combined_2000") == Params(T=2000, nets=True, relapse=True, seasonality=True, c=0.6)
    assert len(PRESETS) == 9
    with pytest.raises(ValueError, match="Unknown preset"):
        get_preset("absent")
    with pytest.raises(ValidationError):
        get_preset("basic_200").T = 100
