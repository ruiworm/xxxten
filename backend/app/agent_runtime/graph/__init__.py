"""Agent graph public API with lazy exports."""

from __future__ import annotations

import importlib
from typing import Any

_EXPORTS = {
    "AgentRuntimeState": "app.agent_runtime.graph.state",
    "ReactState": "app.agent_runtime.graph.react_agent",
    "create_react_agent": "app.agent_runtime.graph.react_agent",
    "OrchestratorState": "app.agent_runtime.graph.orchestrator",
    "build_orchestrator_graph": "app.agent_runtime.graph.orchestrator",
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
