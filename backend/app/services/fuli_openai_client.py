from __future__ import annotations

from openai import OpenAI

from backend.app.core.config import get_settings


class FuliOpenAIClient:
    """
    Backward-compatible wrapper name.
    Internally uses DeepSeek OpenAI-compatible API.
    """

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        timeout: int = 120,
    ) -> None:
        self.client = OpenAI(
            api_key=api_key,
            base_url=base_url,
            timeout=timeout,
        )

    @classmethod
    def from_settings(cls) -> "FuliOpenAIClient":
        settings = get_settings()
        api_key = settings.resolved_deepseek_api_key
        if not api_key:
            raise RuntimeError("DeepSeek API Key 未配置，请设置 DEEPSEEK_API_KEY 或 AUTO_INTERVIEW_DEEPSEEK_API_KEY")
        return cls(
            base_url=settings.deepseek_base_url,
            api_key=api_key,
            timeout=settings.deepseek_timeout,
        )

    def chat(self, model: str, messages: list[dict[str, str]], **kwargs: object) -> dict:
        response = self.client.chat.completions.create(
            model=model,
            messages=messages,
            stream=False,
            **kwargs,
        )
        return response.model_dump()
