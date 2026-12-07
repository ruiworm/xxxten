"""Compatibility re-export for the lightweight permission metadata module.

The implementation lives outside ``app.agent_runtime.tools`` so settings can
read permission defaults without importing every tool implementation.
"""

from app.agent_runtime.tool_permissions import (
    SETTING_KEY_AGENT_BYPASS_TOOL_APPROVAL,
    SETTING_KEY_AGENT_TOOL_PERMISSIONS,
    ToolPermissionMetadata,
    get_default_agent_tool_permissions,
    get_default_tool_permission_mode,
    get_tool_permission_metadata,
    resolve_tool_permission_key,
)

__all__ = [
    "SETTING_KEY_AGENT_BYPASS_TOOL_APPROVAL",
    "SETTING_KEY_AGENT_TOOL_PERMISSIONS",
    "ToolPermissionMetadata",
    "get_default_agent_tool_permissions",
    "get_default_tool_permission_mode",
    "get_tool_permission_metadata",
    "resolve_tool_permission_key",
]
