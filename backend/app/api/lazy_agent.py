"""Lazily mounted Agent API.

The Agent router pulls in the graph, LangGraph, tool implementations, and model
adapters. None of that is needed to render the project list or open a chapter,
so the router is assembled on the first request instead of during process
startup.
"""

from __future__ import annotations

import threading
from typing import Any

from fastapi import FastAPI


class LazyAgentAPI:
    def __init__(self) -> None:
        self._app: FastAPI | None = None
        self._lock = threading.Lock()

    def _build(self) -> FastAPI:
        from app.api.exceptions import register_exception_handlers
        from app.api.routers import agent_runtime

        subapp = FastAPI(
            title="NovelForge Agent API",
            docs_url=None,
            redoc_url=None,
            openapi_url=None,
        )
        subapp.include_router(agent_runtime.router)
        register_exception_handlers(subapp)
        return subapp

    def get_app(self) -> FastAPI:
        app = self._app
        if app is not None:
            return app
        with self._lock:
            if self._app is None:
                self._app = self._build()
            return self._app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        await self.get_app()(scope, receive, send)
