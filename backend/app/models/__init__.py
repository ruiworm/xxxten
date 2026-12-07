# -*- coding: utf-8 -*-
"""
Models Module - 模型相关功能模块。

包含：
- entities: 数据模型实体（Model, ModelProvider）
- repos: 数据仓库（model_repo, model_provider_repo）
- services: 业务逻辑层（ModelService, ModelProviderService）
- adapters: Provider适配器
- strategies: 参数校验策略
- registry: Adapter注册表

导出刻意使用 PEP 562 惰性形式：业务代码基本都是直接 import 子模块
（`app.models.clients.model_params`、`app.models.entities.model` …），
但如果这里急切聚合，每个子模块导入都会顺带把 services → model_factory →
各厂商 SDK 全拉起来，启动阶段平白多花数秒。
"""

from importlib import import_module
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.models.entities import Model, ModelProvider  # noqa: F401
    from app.models.repos import model_provider_repo, model_repo  # noqa: F401
    from app.models.services import (  # noqa: F401
        ModelProviderService,
        ModelService,
    )

_EXPORTS: dict[str, str] = {
    "Model": "app.models.entities",
    "ModelProvider": "app.models.entities",
    "model_repo": "app.models.repos",
    "model_provider_repo": "app.models.repos",
    "ModelService": "app.models.services",
    "ModelProviderService": "app.models.services",
}

__all__ = list(_EXPORTS)


def __getattr__(name: str) -> Any:
    module_name = _EXPORTS.get(name)
    if module_name is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    value = getattr(import_module(module_name), name)
    globals()[name] = value
    return value


def __dir__() -> list[str]:
    return sorted(__all__)
