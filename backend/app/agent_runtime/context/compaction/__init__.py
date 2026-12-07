"""Context compaction primitives with lazy exports."""

from __future__ import annotations

import importlib
from typing import Any

_EXPORTS = {
    "CompactionError": "app.agent_runtime.context.compaction.service",
    "compact_window": "app.agent_runtime.context.compaction.service",
}

__all__ = list(_EXPORTS)


def __getattr__(name: str) -> Any:
    module_name = _EXPORTS.get(name)
    if module_name is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    value = getattr(importlib.import_module(module_name), name)
    globals()[name] = value
    return value


def __dir__() -> list[str]:
    return sorted(set(globals()) | set(__all__))
