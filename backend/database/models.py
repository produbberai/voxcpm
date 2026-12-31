"""ORM models for voice profiles and synthesis history."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.database.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class VoiceProfile(Base):
    """Saved reference voice profile with acoustic metadata and consent record."""

    __tablename__ = "voice_profiles"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    language: Mapped[str] = mapped_column(String(32), default="multilingual", nullable=False)
    source: Mapped[str] = mapped_column(String(32), default="upload", nullable=False)  # upload | recording
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    prompt_transcript: Mapped[str] = mapped_column(Text, default="", nullable=False)

    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    prepared_wav_path: Mapped[str] = mapped_column(String(512), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), default="audio/wav", nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Acoustic metadata extracted via librosa / soundfile / ffprobe
    duration_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    sample_rate: Mapped[int] = mapped_column(Integer, default=16000, nullable=False)
    channels: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    rms_db: Mapped[float] = mapped_column(Float, default=-60.0, nullable=False)
    peak_db: Mapped[float] = mapped_column(Float, default=-60.0, nullable=False)
    silence_ratio: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    clipping_ratio: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    estimated_f0_hz: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Ethical ownership attestation
    consent_confirmed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    consent_timestamp: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    generations: Mapped[list["GenerationRecord"]] = relationship(
        back_populates="voice", passive_deletes=True
    )


class GenerationRecord(Base):
    """Completed VoxCPM 2 synthesis or voice clone record."""

    __tablename__ = "generation_records"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    mode: Mapped[str] = mapped_column(String(32), nullable=False)  # clone | ultimate_clone | tts | voice_design
    voice_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("voice_profiles.id", ondelete="SET NULL"), nullable=True
    )
    voice_name: Mapped[str] = mapped_column(String(160), default="Voice Design", nullable=False)

    text: Mapped[str] = mapped_column(Text, nullable=False)
    style_instruction: Mapped[str] = mapped_column(Text, default="", nullable=False)
    language: Mapped[str] = mapped_column(String(32), default="auto", nullable=False)

    # Inference parameters
    model_id: Mapped[str] = mapped_column(String(128), default="openbmb/VoxCPM2", nullable=False)
    cfg_value: Mapped[float] = mapped_column(Float, default=2.0, nullable=False)
    inference_timesteps: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    speed: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    seed: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Output audio metadata
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    duration_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    sample_rate: Mapped[int] = mapped_column(Integer, default=48000, nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    inference_time_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    rtf: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)  # Real-time factor

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    voice: Mapped[VoiceProfile | None] = relationship(back_populates="generations")
