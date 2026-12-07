"""Compatibility re-export for context settings.

Implementation lives in ``app.agent_runtime.context_settings`` so startup and
API schemas can import defaults without loading the context builder.
"""

from app.agent_runtime.context_settings import (
    DEFAULT_MODEL_REFERENCE,
    LIGHT_MODEL_REFERENCE,
    SESSION_MODEL_REFERENCE,
    ContextSettings,
    load_context_settings,
    parse_context_settings,
)

__all__ = [
    "DEFAULT_MODEL_REFERENCE",
    "LIGHT_MODEL_REFERENCE",
    "SESSION_MODEL_REFERENCE",
    "ContextSettings",
    "load_context_settings",
    "parse_context_settings",
]
