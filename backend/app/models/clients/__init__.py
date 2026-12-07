# -*- coding: utf-8 -*-
"""
Clients Module - 模型调用客户端模块。

包含：
- ClientFactory: HTTP客户端工厂
- LLMClient: LLM模型调用（流式/非流式）
- EmbeddingClient: Embedding模型调用
- RerankClient: Rerank 模型调用

注意：这里刻意使用 PEP 562 惰性导出。LLM / Embedding / Rerank 客户端会把
langchain_core、langsmith 以及各厂商 SDK 一并拉起来（实测约 3.5s），而启动阶段
真正需要本包的只有 `app.models.clients.model_params` 这类纯类型模块。改成惰性导出后，
`from app.models.clients import LLMClient` 依旧可用，只是把重量级的实际导入推迟到首次使用时。
"""

from importlib import import_module
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.models.clients.client_factory import ClientFactory  # noqa: F401
    from app.models.clients.embedding_client import (  # noqa: F401
        EmbeddingClient,
        EmbeddingConfig,
        EmbeddingResponse,
    )
    from app.models.clients.llm_client import (  # noqa: F401
        LLMClient,
        LLMConfig,
        LLMResponse,
        LLMStreamChunk,
    )
    from app.models.clients.rerank_client import (  # noqa: F401
        RerankClient,
        RerankConfig,
        RerankItem,
        RerankResponse,
    )

_EXPORTS: dict[str, str] = {
    "ClientFactory": "app.models.clients.client_factory",
    "EmbeddingClient": "app.models.clients.embedding_client",
    "EmbeddingConfig": "app.models.clients.embedding_client",
    "EmbeddingResponse": "app.models.clients.embedding_client",
    "LLMClient": "app.models.clients.llm_client",
    "LLMConfig": "app.models.clients.llm_client",
    "LLMResponse": "app.models.clients.llm_client",
    "LLMStreamChunk": "app.models.clients.llm_client",
    "RerankClient": "app.models.clients.rerank_client",
    "RerankConfig": "app.models.clients.rerank_client",
    "RerankItem": "app.models.clients.rerank_client",
    "RerankResponse": "app.models.clients.rerank_client",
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
