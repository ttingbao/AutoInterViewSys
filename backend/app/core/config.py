from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Auto Interview System"
    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    frontend_url: str = "http://127.0.0.1:4173"
    artifact_dir: str = "test-artifacts"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_prefix="AUTO_INTERVIEW_",
        extra="ignore",
    )

    @property
    def backend_base_url(self) -> str:
        return f"http://{self.backend_host}:{self.backend_port}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
