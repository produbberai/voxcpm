"""Configuration management for the VoxCPM 2 FastAPI backend."""

from __future__ import annotations

import os
import platform
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Typed application settings loaded from environment / .env file."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "VoxCPM 2 Voice Cloning Studio"
    app_version: str = "1.1.0"
    app_host: str = "0.0.0.0"
    app_port: int = 8000

    # Optional Bearer Token authentication for remote exposure.
    # Leave empty for open localhost use; set a strong random string when exposing remotely.
    api_bearer_token: str = ""

    # Model configuration
    voxcpm_model_id: str = "openbmb/VoxCPM2"
    voxcpm_local_path: str = ""
    voxcpm_device: str = "auto"  # auto | cuda | cpu
    voxcpm_disable_optimize: bool = platform.system().lower() == "windows"
    voxcpm_load_denoiser: bool = False
    voxcpm_preload_model: bool = False

    # Optional Whisper ASR model for auto-transcribing reference audio (Hi-Fi cloning)
    whisper_model_size: str = "base"  # tiny | base | small | medium | large-v3

    # Storage paths
    voices_dir: Path = BASE_DIR / "outputs" / "voices"
    generations_dir: Path = BASE_DIR / "outputs" / "generations"
    models_cache_dir: Path = BASE_DIR / "models"

    # Database (SQLite by default; upgradeable to PostgreSQL via env var)
    database_url: str = f"sqlite:///{(BASE_DIR / 'voxcpm_studio.db').as_posix()}"

    # Security & upload limits
    max_upload_mb: int = 50
    allowed_audio_extensions: tuple[str, ...] = (".wav", ".mp3", ".flac", ".ogg", ".webm", ".m4a")
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def auth_enabled(self) -> bool:
        return bool(self.api_bearer_token.strip())

    @property
    def resolved_model_source(self) -> str:
        """Return local checkpoint path if configured and exists, otherwise HF repo ID."""
        if self.voxcpm_local_path:
            local = Path(self.voxcpm_local_path)
            if local.exists():
                return str(local)
        return self.voxcpm_model_id

    def ensure_directories(self) -> None:
        self.voices_dir.mkdir(parents=True, exist_ok=True)
        self.generations_dir.mkdir(parents=True, exist_ok=True)
        self.models_cache_dir.mkdir(parents=True, exist_ok=True)
        os.environ.setdefault("HF_HOME", str(self.models_cache_dir))


settings = Settings()
settings.ensure_directories()
