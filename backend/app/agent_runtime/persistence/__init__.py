"""Agent 运行时消息持久化层公共 API（按需加载）。"""

from __future__ import annotations

import importlib
from typing import Any

_MODULES = {
    "compaction_repo": "app.agent_runtime.persistence.compaction_repo",
    "repo": "app.agent_runtime.persistence.repo",
}

_EXPORTS = {
    "PersistenceError": "app.agent_runtime.persistence.errors",
    "PersistenceLoadError": "app.agent_runtime.persistence.errors",
    "PersistenceWriteError": "app.agent_runtime.persistence.errors",
    "load_history": "app.agent_runtime.persistence.loader",
    "MessagePersister": "app.agent_runtime.persistence.persister",
    "PersistedMessage": "app.agent_runtime.persistence.types",
    "PersistedCompaction": "app.agent_runtime.persistence.compaction_types",
}

__all__ = [*_MODULES, *_EXPORTS]


def __getattr__(name: str) -> Any:
    module_name = _MODULES.get(name)
    if module_name is not None:
        value = importlib.import_module(module_name)
    else:
        module_name = _EXPORTS.get(name)
        if module_name is None:
            raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
        value = getattr(importlib.import_module(module_name), name)
    globals()[name] = value
    return value


def __dir__() -> list[str]:
    return sorted(set(globals()) | set(__all__))
