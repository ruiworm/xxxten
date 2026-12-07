# -*- coding: utf-8 -*-
"""供应商请求调参表。

同一个 OpenAI 兼容请求，各家能接受的字段并不相同：思考开关的键名、
输出上限的字段名、是否支持强制工具调用，都有差异。这里集中处理这些差异，
不改提示词、不做业务判断。

规则来源是对各家的实际调用验证，集中在三处：

1. ``thinking_params`` —— 思考开关翻译。表里没有的供应商不下发任何字段，
   由用户在「额外请求参数」里自填。
2. ``OUTPUT_CAP_KEYS`` / ``preferred_output_cap_key`` —— 输出上限字段名。
   OpenAI 官方新模型只认 ``max_completion_tokens``。
3. ``forced_tool_choice_unsupported`` —— 强制工具调用是否会被拒。
   DeepSeek 开启思考时传 ``tool_choice=required`` 会直接 400。
"""

from __future__ import annotations

import json
from typing import Any, Final

THINKING_FOLLOW: Final = ""
THINKING_ON: Final = "on"
THINKING_OFF: Final = "off"
THINKING_VALUES: Final[frozenset[str]] = frozenset(
    {THINKING_FOLLOW, THINKING_ON, THINKING_OFF}
)

#: 非流式请求最少给足的输出上限。思考型模型把思考计入输出上限，
#: 上限太小会拿回空正文或半截 JSON。
NON_STREAM_MIN_TOKENS: Final = 2048

#: 各家对输出上限的叫法。
OUTPUT_CAP_KEYS: Final[tuple[str, ...]] = (
    "max_tokens",
    "max_completion_tokens",
    "max_output_tokens",
)

#: provider_type（目录里的规范码）→ 调参用的供应商家族。
_PROVIDER_FAMILY: Final[dict[str, str]] = {
    "deepseek": "deepseek",
    "zhipuai": "zhipu",
    "bigmodel": "zhipu",
    "alibaba-cn": "aliyun",
    "alibaba": "aliyun",
    "aliyun": "aliyun",
    "dashscope": "aliyun",
    "siliconflow-cn": "siliconflow",
    "siliconflow": "siliconflow",
    "volcengine": "volcengine",
    "volces": "volcengine",
    "openrouter": "openrouter",
    "google": "gemini",
    "google-genai": "gemini",
    "gemini": "gemini",
    "gemini-compatible": "gemini",
    "openai": "openai",
    "ollama": "local",
    "lmstudio": "local",
    "lm-studio": "local",
}

#: base_url 特征 → 供应商家族。用户用「第三方自定义」接入时靠这个兜底。
_URL_HINTS: Final[tuple[tuple[str, str], ...]] = (
    ("api.deepseek.com", "deepseek"),
    ("dashscope.aliyuncs.com", "aliyun"),
    ("aliyuncs.com", "aliyun"),
    ("open.bigmodel.cn", "zhipu"),
    ("bigmodel.cn", "zhipu"),
    ("siliconflow", "siliconflow"),
    ("volces.com", "volcengine"),
    ("openrouter.ai", "openrouter"),
    ("generativelanguage.googleapis.com", "gemini"),
    ("googleapis.com", "gemini"),
    ("localhost", "local"),
    ("127.0.0.1", "local"),
)


def normalize_thinking(value: object) -> str:
    """把任意输入收敛到 ``""`` / ``"on"`` / ``"off"``。"""
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in THINKING_VALUES:
            return normalized
    return THINKING_FOLLOW


def resolve_provider_family(provider_type: str | None, base_url: str | None) -> str:
    """确定供应商家族：先查规范码，再按地址猜，都没有就返回空串。

    ``openai-compatible`` 这类「自定义」类型只是个壳，真正的厂商要看地址——
    用户把 DeepSeek 填进自定义连接时，``provider_type`` 依然是
    ``openai-compatible``，不能按字面当成 OpenAI 处理。
    """
    code = (provider_type or "").strip().lower()
    if code in _PROVIDER_FAMILY:
        return _PROVIDER_FAMILY[code]

    is_custom_shell = not code or code in {
        "openai-compatible",
        "openai_compatible",
        "custom",
        "compatible",
    }

    url = (base_url or "").strip().lower()
    for hint, family in _URL_HINTS:
        if hint in url:
            return family
    if is_custom_shell:
        return code

    if code.startswith("deepseek"):
        return "deepseek"
    if code.startswith("openai"):
        return "openai"
    if code.startswith("anthropic") or code.startswith("claude"):
        return "anthropic"
    return code


def thinking_params(provider_family: str, enabled: bool) -> dict[str, Any] | None:
    """思考开关翻译：各家字段不同；表里没有的返回 ``None``，不下发任何字段。"""
    if provider_family in {"deepseek", "zhipu", "volcengine"}:
        return {"thinking": {"type": "enabled" if enabled else "disabled"}}
    if provider_family in {"aliyun", "siliconflow"}:
        return {"enable_thinking": enabled}
    if provider_family == "openrouter":
        return {"reasoning": {"enabled": enabled}}
    if provider_family in {"gemini", "local"}:
        # 这两家没有正向开关，只能显式关；开就是默认行为。
        return None if enabled else {"reasoning_effort": "none"}
    return None


def forced_tool_choice_unsupported(provider_family: str, thinking_enabled: bool) -> bool:
    """开着思考的 DeepSeek 只认 auto / none，传 required 服务端直接 400。"""
    return provider_family == "deepseek" and thinking_enabled


def is_openai_official(base_url: str | None) -> bool:
    return "api.openai.com" in (base_url or "")


def is_openai_reasoning_model(model_code: str | None) -> bool:
    """OpenAI 推理系（o1/o3/o4/gpt-5 系）不接受自定义温度。"""
    code = (model_code or "").strip().lower()
    if code.startswith("gpt-5"):
        return True
    if len(code) >= 2 and code[0] == "o" and code[1].isdigit():
        return True
    return False


def parse_extra_params(raw: str | None) -> dict[str, Any]:
    """解析用户填的额外请求参数。

    只接受 JSON 对象。空文本返回空字典；格式错误抛 ``ValueError``，
    错误信息直接面向用户，所以要说明白哪里不对。
    """
    text = (raw or "").strip()
    if not text:
        return {}
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(
            f"额外请求参数不是合法 JSON（第 {exc.lineno} 行第 {exc.colno} 列）：{exc.msg}"
        ) from exc
    if not isinstance(parsed, dict):
        raise ValueError('额外请求参数必须是 JSON 对象，例如 {"top_k": 20}')
    return parsed


def normalize_extra_params(raw: str | None) -> str:
    """校验并归一化额外请求参数，返回可入库的紧凑 JSON 文本。"""
    parsed = parse_extra_params(raw)
    if not parsed:
        return ""
    return json.dumps(parsed, ensure_ascii=False, separators=(",", ":"))
