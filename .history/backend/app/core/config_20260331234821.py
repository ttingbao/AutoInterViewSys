from functools import lru_cache
import os

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Auto Interview System"
    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    frontend_url: str = "http://127.0.0.1:4173"
    artifact_dir: str = "test-artifacts"
    interview_project_name: str = "默认访谈项目"
    mysql_host: str = "127.0.0.1"
    mysql_port: int = 3306
    mysql_user: str = "root"
    mysql_password: str = "123456"
    mysql_database: str = "auto_interview_sys"
    fuli_base_url: str = "http://43.156.166.141:8318/v1"
    fuli_username: str = "chaotai_chensiting"
    fuli_password: str = "bqqxll"
    fuli_model: str = "openai/gpt-5.4"
    fuli_timeout: int = 120
    whisper_model_size: str = "small"
    whisper_compute_type: str = "int8"
    whisper_device: str = "auto"
    whisper_language: str = "zh"
    whisper_beam_size: int = 4
    whisper_vad_filter: bool = True
    asr_provider: str = "aliyun"
    aliyun_access_key_id: str = ""
    aliyun_access_key_secret: str = ""
    aliyun_nls_appkey: str = ""
    aliyun_nls_region: str = "cn-shanghai"
    aliyun_nls_gateway_host: str = "nls-gateway-cn-shanghai.aliyuncs.com"
    aliyun_nls_enable_punctuation: bool = Trueno
    aliyun_nls_enable_itn: bool = True

    model_config = SettingsConfigDict(
        env_file=".env",
        env_prefix="AUTO_INTERVIEW_",
        extra="ignore",
    )

    @property
    def backend_base_url(self) -> str:
        return f"http://{self.backend_host}:{self.backend_port}"

    @property
    def resolved_fuli_username(self) -> str:
        return os.getenv("BIFROST_ADMIN_USERNAME", self.fuli_username)

    @property
    def resolved_fuli_password(self) -> str:
        return os.getenv("BIFROST_ADMIN_PASSWORD", self.fuli_password)


@lru_cache
def get_settings() -> Settings:
    return Settings()

