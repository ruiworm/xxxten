# -*- coding: utf-8 -*-
"""供应商调参表与请求体注入的单元测试。"""

from __future__ import annotations

import pytest

from app.models.clients.model_factory import ModelConfig, _openai_compatible_kwargs
from app.models.clients.provider_tuning import (
    THINKING_FOLLOW,
    THINKING_OFF,
    THINKING_ON,
    forced_tool_choice_unsupported,
    is_openai_reasoning_model,
    normalize_extra_params,
    normalize_thinking,
    parse_extra_params,
    resolve_provider_family,
    thinking_params,
)


def _config(**overrides) -> ModelConfig:
    base = {
        "provider_type": "openai-compatible",
        "base_url": "https://api.deepseek.com/v1",
        "api_key": "k",
        "model_id": "deepseek-v4-flash",
    }
    base.update(overrides)
    return ModelConfig(**base)


class TestNormalizeThinking:
    @pytest.mark.parametrize("value", ["on", "ON", " On ", "true", "1", "enabled"])
    def test_truthy_aliases(self, value: str) -> None:
        # 只有规范值算数；其余一律回落到「跟随默认」，避免误关思考。
        expected = THINKING_ON if value.strip().lower() == "on" else THINKING_FOLLOW
        assert normalize_thinking(value) == expected

    @pytest.mark.parametrize("value", ["off", "OFF", " off "])
    def test_off(self, value: str) -> None:
        assert normalize_thinking(value) == THINKING_OFF

    @pytest.mark.parametrize("value", [None, "", "auto", "yes", 0, []])
    def test_unknown_falls_back_to_follow(self, value: object) -> None:
        assert normalize_thinking(value) == THINKING_FOLLOW


class TestResolveProviderFamily:
    @pytest.mark.parametrize(
        ("provider_type", "expected"),
        [
            ("deepseek", "deepseek"),
            ("zhipuai", "zhipu"),
            ("alibaba-cn", "aliyun"),
            ("siliconflow-cn", "siliconflow"),
            ("openrouter", "openrouter"),
            ("google-genai", "gemini"),
        ],
    )
    def test_known_codes(self, provider_type: str, expected: str) -> None:
        assert resolve_provider_family(provider_type, "") == expected

    @pytest.mark.parametrize(
        ("base_url", "expected"),
        [
            ("https://api.deepseek.com/v1", "deepseek"),
            ("https://dashscope.aliyuncs.com/compatible-mode/v1", "aliyun"),
            ("https://open.bigmodel.cn/api/paas/v4", "zhipu"),
            ("https://api.siliconflow.cn/v1", "siliconflow"),
            ("https://ark.cn-beijing.volces.com/api/v3", "volcengine"),
            ("https://openrouter.ai/api/v1", "openrouter"),
            ("http://127.0.0.1:11434/v1", "local"),
        ],
    )
    def test_url_hints_for_custom_connections(self, base_url: str, expected: str) -> None:
        assert resolve_provider_family("openai-compatible", base_url) == expected

    def test_unknown_stays_unknown(self) -> None:
        assert resolve_provider_family("openai-compatible", "https://api.example.com/v1") == (
            "openai-compatible"
        )


class TestThinkingParams:
    def test_deepseek_family_uses_nested_thinking(self) -> None:
        assert thinking_params("deepseek", False) == {"thinking": {"type": "disabled"}}
        assert thinking_params("zhipu", True) == {"thinking": {"type": "enabled"}}
        assert thinking_params("volcengine", False) == {"thinking": {"type": "disabled"}}

    def test_qwen_and_siliconflow_use_enable_thinking(self) -> None:
        assert thinking_params("aliyun", False) == {"enable_thinking": False}
        assert thinking_params("siliconflow", True) == {"enable_thinking": True}

    def test_openrouter_uses_reasoning_object(self) -> None:
        assert thinking_params("openrouter", False) == {"reasoning": {"enabled": False}}

    def test_gemini_and_local_only_support_explicit_off(self) -> None:
        assert thinking_params("gemini", False) == {"reasoning_effort": "none"}
        assert thinking_params("gemini", True) is None
        assert thinking_params("local", True) is None

    def test_unknown_provider_sends_nothing(self) -> None:
        assert thinking_params("openai-compatible", False) is None


class TestExtraParamsParsing:
    def test_empty_returns_empty_dict(self) -> None:
        assert parse_extra_params("") == {}
        assert parse_extra_params(None) == {}
        assert parse_extra_params("   ") == {}

    def test_valid_object(self) -> None:
        assert parse_extra_params('{"top_k": 20, "seed": 7}') == {"top_k": 20, "seed": 7}

    def test_error_message_points_at_position(self) -> None:
        with pytest.raises(ValueError) as excinfo:
            parse_extra_params('{"top_k": }')
        message = str(excinfo.value)
        assert "不是合法 JSON" in message
        assert "行" in message and "列" in message

    def test_non_object_rejected(self) -> None:
        with pytest.raises(ValueError, match="必须是 JSON 对象"):
            parse_extra_params("[1, 2, 3]")

    def test_normalize_compacts_and_validates(self) -> None:
        assert normalize_extra_params('{ "top_k" : 20 }') == '{"top_k":20}'
        assert normalize_extra_params("") == ""
        with pytest.raises(ValueError):
            normalize_extra_params("{oops}")


class TestProviderQuirks:
    def test_deepseek_rejects_forced_tool_choice_while_thinking(self) -> None:
        assert forced_tool_choice_unsupported("deepseek", True) is True
        assert forced_tool_choice_unsupported("deepseek", False) is False
        assert forced_tool_choice_unsupported("zhipu", True) is False

    @pytest.mark.parametrize("code", ["o1", "o3-mini", "gpt-5", "GPT-5-mini"])
    def test_openai_reasoning_models(self, code: str) -> None:
        assert is_openai_reasoning_model(code) is True

    @pytest.mark.parametrize("code", ["gpt-4o", "openai/gpt-4o", "claude-3", "o"])
    def test_non_reasoning_models(self, code: str) -> None:
        assert is_openai_reasoning_model(code) is False


class TestExtraBodyInjection:
    def test_thinking_translated_for_custom_deepseek_connection(self) -> None:
        kwargs = _openai_compatible_kwargs(_config(thinking="off"))
        assert kwargs["extra_body"]["thinking"] == {"type": "disabled"}

    def test_qwen_thinking_off(self) -> None:
        config = _config(
            provider_type="alibaba-cn",
            base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
            thinking="off",
        )
        kwargs = _openai_compatible_kwargs(config)
        assert kwargs["extra_body"]["enable_thinking"] is False

    def test_follow_mode_sends_nothing_for_thinking(self) -> None:
        kwargs = _openai_compatible_kwargs(_config(thinking="", top_k=0, min_p=0.0, top_a=0.0))
        assert "extra_body" not in kwargs

    def test_extra_params_merged(self) -> None:
        kwargs = _openai_compatible_kwargs(
            _config(extra_params='{"seed": 42, "response_format": {"type": "json_object"}}')
        )
        assert kwargs["extra_body"]["seed"] == 42
        assert kwargs["extra_body"]["response_format"] == {"type": "json_object"}

    def test_reserved_keys_are_ignored(self) -> None:
        kwargs = _openai_compatible_kwargs(
            _config(
                extra_params=(
                    '{"model": "hijack", "messages": [], "stream": false,'
                    ' "tools": [], "tool_choice": "required", "max_tokens": 99999,'
                    ' "seed": 1}'
                )
            )
        )
        extra_body = kwargs["extra_body"]
        assert extra_body == {"seed": 1}
        assert "max_tokens" not in extra_body

    def test_extra_params_override_thinking(self) -> None:
        # 作者填的额外参数最后一个生效：供应商字段名变了可以自己顶上去。
        kwargs = _openai_compatible_kwargs(
            _config(thinking="off", extra_params='{"thinking": {"type": "enabled"}}')
        )
        assert kwargs["extra_body"]["thinking"] == {"type": "enabled"}

    def test_invalid_extra_params_does_not_raise(self) -> None:
        # 手工改库留下的脏数据不应该把对话打断。
        kwargs = _openai_compatible_kwargs(_config(extra_params="{broken"))
        assert "extra_body" not in kwargs

    def test_default_sampling_params_still_present(self) -> None:
        kwargs = _openai_compatible_kwargs(_config(top_k=40, repetition_penalty=1.1))
        assert kwargs["extra_body"]["top_k"] == 40
        assert kwargs["extra_body"]["repetition_penalty"] == 1.1
