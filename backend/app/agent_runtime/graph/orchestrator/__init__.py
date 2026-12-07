"""Orchestrator graph public API with lazy exports."""

from __future__ import annotations

import importlib
from typing import Any

_EXPORTS = {
    "build_orchestrator_graph": "app.agent_runtime.graph.orchestrator.graph",
    "primary_node": "app.agent_runtime.graph.orchestrator.graph",
    "OrchestratorState": "app.agent_runtime.graph.orchestrator.state",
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
