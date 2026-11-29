"""Discrete-time human and mosquito populations from paper §§3.1–3.6."""

from .model import simulate
from .params import Params, get_preset

__all__ = ["Params", "get_preset", "simulate"]
