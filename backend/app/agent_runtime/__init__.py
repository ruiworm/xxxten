"""Agent runtime public API.

Exports are resolved lazily. Importing a low-level module (for example the
checkpointer during application startup) must not eagerly load the graph,
tool implementations, or session runner.
"""

from __future__ import annotations

import importlib
from typing import Any

_EXPORTS = {
    "TerminationCondition": "app.agent_runtime.types",
    "ReactAgentConfig": "app.agent_runtime.types",
    "AgentRuntimeState": "app.agent_runtime.graph.state",
    "OrchestratorState": "app.agent_runtime.graph.orchestrator",
    "build_orchestrator_graph": "app.agent_runtime.graph.orchestrator",
    "SessionRunner": "app.agent_runtime.runner.session_runner",
    "AgentTool": "app.agent_runtime.tools",
    "ToolRegistry": "app.agent_runtime.tools",
    "ToolExecutionError": "app.agent_runtime.tools",
    "MessagePersister": "app.agent_runtime.persistence",
    "PersistedMessage": "app.agent_runtime.persistence",
    "PersistenceError": "app.agent_runtime.persistence",
    "PersistenceLoadError": "app.agent_runtime.persistence",
    "PersistenceWriteError": "app.agent_runtime.persistence",
    "load_history": "app.agent_runtime.persistence",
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
