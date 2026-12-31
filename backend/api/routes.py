"""FastAPI router implementing all VoxCPM 2 Voice Cloning Studio endpoints."""

from __future__ import annotations

import logging
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from backend.audio.processor import (
    analyze_audio,
    apply_speed_adjustment,
    convert_to_conditioning_wav,
)
from backend.config import settings
from backend.database.db import get_db
from backend.database.models import GenerationRecord, VoiceProfile
from backend.models.voxcpm_engine import voxcpm_engine
from backend.services.system_service import get_system_status

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api")


class VoiceRenameRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    description: str | None = None
    prompt_transcript: str | None = None
    language: str | None = None


class CloneRequest(BaseModel):
    voice_id: str | None = None
    text: str = Field(..., min_length=1, max_length=4000)
    style_instruction: str = ""
    prompt_text: str = ""
    language: str = "auto"
    cfg_value: float = Field(default=2.0, ge=0.5, le=5.0)
    inference_timesteps: int = Field(default=10, ge=4, le=32)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    seed: int | None = None
    consent_confirmed: bool = False


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    voice_id: str | None = None
    voice_design_prompt: str = ""
    style_instruction: str = ""
    language: str = "auto"
    cfg_value: float = Field(default=2.0, ge=0.5, le=5.0)
    inference_timesteps: int = Field(default=10, ge=4, le=32)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    seed: int | None = None


def serialize_voice(voice: VoiceProfile) -> dict:
    return {
        "id": voice.id,
        "name": voice.name,
        "language": voice.language,
        "source": voice.source,
        "description": voice.description,
        "promptTranscript": voice.prompt_transcript,
        "audioUrl": f"/api/audio/voices/{voice.filename}",
        "originalFilename": voice.original_filename,
        "fileSizeBytes": voice.file_size_bytes,
        "analysis": {
            "durationSeconds": voice.duration_seconds,
            "sampleRate": voice.sample_rate,
            "channels": voice.channels,
            "rmsDb": voice.rms_db,
            "peakDb": voice.peak_db,
            "silenceRatio": voice.silence_ratio,
            "clippingRatio": voice.clipping_ratio,
            "estimatedF0Hz": voice.estimated_f0_hz,
            "advisories": [],
        },
        "consentConfirmed": voice.consent_confirmed,
        "consentTimestamp": voice.consent_timestamp.isoformat() if voice.consent_timestamp else None,
        "createdAt": voice.created_at.isoformat(),
        "updatedAt": voice.updated_at.isoformat(),
    }


def serialize_generation(rec: GenerationRecord) -> dict:
    return {
        "id": rec.id,
        "mode": rec.mode,
        "voiceId": rec.voice_id,
        "voiceName": rec.voice_name,
        "text": rec.text,
        "styleInstruction": rec.style_instruction,
        "language": rec.language,
        "modelId": rec.model_id,
        "cfgValue": rec.cfg_value,
        "inferenceTimesteps": rec.inference_timesteps,
        "speed": rec.speed,
        "seed": rec.seed,
        "audioUrl": f"/api/audio/generations/{rec.filename}",
        "filename": rec.filename,
        "durationSeconds": rec.duration_seconds,
        "sampleRate": rec.sample_rate,
        "fileSizeBytes": rec.file_size_bytes,
        "inferenceTimeSeconds": rec.inference_time_seconds,
        "rtf": rec.rtf,
        "createdAt": rec.created_at.isoformat(),
    }


@router.get("/system/status")
def system_status() -> dict:
    return get_system_status()


@router.post("/system/load-model")
def load_model() -> dict:
    try:
        voxcpm_engine.load()
        return {"ok": True, "status": get_system_status()}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/system/unload-model")
def unload_model() -> dict:
    voxcpm_engine.unload()
    return {"ok": True, "status": get_system_status()}


@router.post("/voice/upload")
async def upload_voice(
    file: UploadFile = File(...),
    name: str = Form("Untitled Voice"),
    language: str = Form("multilingual"),
    source: str = Form("upload"),
    description: str = Form(""),
    prompt_transcript: str = Form(""),
    consent_confirmed: str = Form("false"),
    db: Session = Depends(get_db),
) -> dict:
    consent = consent_confirmed.strip().lower() in ("true", "1", "yes")
    if not consent:
        raise HTTPException(
            status_code=400,
            detail="Explicit permission confirmation is required. Only clone voices you own or have permission to use.",
        )

    original_name = file.filename or "reference.wav"
    suffix = Path(original_name).suffix.lower() or ".wav"
    if suffix not in settings.allowed_audio_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format '{suffix}'. Supported formats: WAV, MP3, FLAC, OGG, WebM, M4A.",
        )

    voice_id = uuid.uuid4().hex[:12]
    raw_path = settings.voices_dir / f"{voice_id}_raw{suffix}"
    clean_filename = f"{voice_id}.wav"
    prepared_path = settings.voices_dir / clean_filename

    try:
        with raw_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        size_bytes = raw_path.stat().st_size
        if size_bytes > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail=f"Audio file exceeds the {settings.max_upload_mb} MB limit.",
            )

        convert_to_conditioning_wav(raw_path, prepared_path, target_sample_rate=16000)
        analysis = analyze_audio(prepared_path)
    except HTTPException:
        raw_path.unlink(missing_ok=True)
        prepared_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        raw_path.unlink(missing_ok=True)
        prepared_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Audio analysis failed: {exc}") from exc
    finally:
        raw_path.unlink(missing_ok=True)

    now = datetime.now(timezone.utc)
    voice = VoiceProfile(
        id=voice_id,
        name=name.strip() or "Untitled Voice",
        language=language.strip() or "multilingual",
        source=source if source in ("upload", "recording") else "upload",
        description=description.strip(),
        prompt_transcript=prompt_transcript.strip(),
        filename=clean_filename,
        original_filename=original_name,
        prepared_wav_path=str(prepared_path),
        mime_type="audio/wav",
        file_size_bytes=prepared_path.stat().st_size,
        duration_seconds=analysis.duration_seconds,
        sample_rate=analysis.sample_rate,
        channels=analysis.channels,
        rms_db=analysis.rms_db,
        peak_db=analysis.peak_db,
        silence_ratio=analysis.silence_ratio,
        clipping_ratio=analysis.clipping_ratio,
        estimated_f0_hz=analysis.estimated_f0_hz,
        consent_confirmed=True,
        consent_timestamp=now,
    )
    db.add(voice)
    db.commit()
    db.refresh(voice)

    payload = serialize_voice(voice)
    payload["analysis"]["advisories"] = analysis.advisories
    return payload


@router.get("/voices")
def list_voices(db: Session = Depends(get_db)) -> dict:
    voices = db.scalars(select(VoiceProfile).order_by(desc(VoiceProfile.created_at))).all()
    return {"voices": [serialize_voice(v) for v in voices]}


@router.patch("/voices/{voice_id}")
def update_voice(
    voice_id: str,
    body: VoiceRenameRequest,
    db: Session = Depends(get_db),
) -> dict:
    voice = db.get(VoiceProfile, voice_id)
    if not voice:
        raise HTTPException(status_code=404, detail="Voice profile not found.")
    voice.name = body.name.strip()
    if body.description is not None:
        voice.description = body.description.strip()
    if body.prompt_transcript is not None:
        voice.prompt_transcript = body.prompt_transcript.strip()
    if body.language is not None:
        voice.language = body.language.strip()
    db.commit()
    db.refresh(voice)
    return serialize_voice(voice)


@router.delete("/voices/{voice_id}")
def delete_voice(voice_id: str, db: Session = Depends(get_db)) -> dict:
    voice = db.get(VoiceProfile, voice_id)
    if not voice:
        raise HTTPException(status_code=404, detail="Voice profile not found.")
    wav_path = settings.voices_dir / voice.filename
    wav_path.unlink(missing_ok=True)
    db.delete(voice)
    db.commit()
    return {"deleted": True, "id": voice_id}


@router.post("/voice/clone")
def clone_voice(body: CloneRequest, db: Session = Depends(get_db)) -> dict:
    if not body.consent_confirmed:
        raise HTTPException(
            status_code=400,
            detail="Consent confirmation is required before cloning any voice.",
        )

    if not body.voice_id:
        raise HTTPException(status_code=400, detail="Please select or upload a reference voice profile.")

    voice = db.get(VoiceProfile, body.voice_id)
    if not voice:
        raise HTTPException(status_code=404, detail="Selected voice profile was not found.")

    ref_path = Path(voice.prepared_wav_path)
    if not ref_path.exists():
        ref_path = settings.voices_dir / voice.filename
    if not ref_path.exists():
        raise HTTPException(status_code=404, detail="Reference audio file is missing on disk.")

    gen_id = uuid.uuid4().hex[:12]
    raw_out = settings.generations_dir / f"{gen_id}_raw.wav"
    final_filename = f"{gen_id}.wav"
    final_out = settings.generations_dir / final_filename

    effective_prompt_text = (body.prompt_text or voice.prompt_transcript or "").strip()
    use_ultimate = bool(effective_prompt_text)

    try:
        result = voxcpm_engine.synthesize(
            text=body.text,
            output_wav_path=raw_out,
            style_instruction=body.style_instruction,
            reference_wav_path=ref_path,
            prompt_wav_path=ref_path if use_ultimate else None,
            prompt_text=effective_prompt_text if use_ultimate else None,
            cfg_value=body.cfg_value,
            inference_timesteps=body.inference_timesteps,
            seed=body.seed,
        )
        apply_speed_adjustment(raw_out, final_out, body.speed, result.sample_rate)
        raw_out.unlink(missing_ok=True)
        final_analysis = analyze_audio(final_out)
    except Exception as exc:
        raw_out.unlink(missing_ok=True)
        final_out.unlink(missing_ok=True)
        logger.exception("Voice clone failed: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    record = GenerationRecord(
        id=gen_id,
        mode="ultimate_clone" if use_ultimate else "clone",
        voice_id=voice.id,
        voice_name=voice.name,
        text=body.text.strip(),
        style_instruction=body.style_instruction.strip(),
        language=body.language,
        model_id=result.model_id,
        cfg_value=body.cfg_value,
        inference_timesteps=body.inference_timesteps,
        speed=body.speed,
        seed=body.seed,
        filename=final_filename,
        duration_seconds=final_analysis.duration_seconds,
        sample_rate=final_analysis.sample_rate,
        file_size_bytes=final_out.stat().st_size,
        inference_time_seconds=result.inference_time_seconds,
        rtf=result.rtf,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return serialize_generation(record)


@router.post("/tts/generate")
def generate_tts(body: TTSRequest, db: Session = Depends(get_db)) -> dict:
    ref_path: Path | None = None
    voice_name = "Voice Design"
    voice_id: str | None = None
    prompt_text: str | None = None
    mode = "voice_design" if body.voice_design_prompt.strip() else "tts"

    if body.voice_id:
        voice = db.get(VoiceProfile, body.voice_id)
        if not voice:
            raise HTTPException(status_code=404, detail="Selected voice profile was not found.")
        ref_path = Path(voice.prepared_wav_path)
        if not ref_path.exists():
            ref_path = settings.voices_dir / voice.filename
        voice_id = voice.id
        voice_name = voice.name
        prompt_text = voice.prompt_transcript or None
        mode = "tts"

    combined_style = " ".join(
        part.strip() for part in [body.voice_design_prompt, body.style_instruction] if part.strip()
    )

    gen_id = uuid.uuid4().hex[:12]
    raw_out = settings.generations_dir / f"{gen_id}_raw.wav"
    final_filename = f"{gen_id}.wav"
    final_out = settings.generations_dir / final_filename

    try:
        result = voxcpm_engine.synthesize(
            text=body.text,
            output_wav_path=raw_out,
            style_instruction=combined_style,
            reference_wav_path=ref_path,
            prompt_wav_path=ref_path if (ref_path and prompt_text) else None,
            prompt_text=prompt_text,
            cfg_value=body.cfg_value,
            inference_timesteps=body.inference_timesteps,
            seed=body.seed,
        )
        apply_speed_adjustment(raw_out, final_out, body.speed, result.sample_rate)
        raw_out.unlink(missing_ok=True)
        final_analysis = analyze_audio(final_out)
    except Exception as exc:
        raw_out.unlink(missing_ok=True)
        final_out.unlink(missing_ok=True)
        logger.exception("TTS generation failed: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    record = GenerationRecord(
        id=gen_id,
        mode=mode,
        voice_id=voice_id,
        voice_name=voice_name,
        text=body.text.strip(),
        style_instruction=combined_style,
        language=body.language,
        model_id=result.model_id,
        cfg_value=body.cfg_value,
        inference_timesteps=body.inference_timesteps,
        speed=body.speed,
        seed=body.seed,
        filename=final_filename,
        duration_seconds=final_analysis.duration_seconds,
        sample_rate=final_analysis.sample_rate,
        file_size_bytes=final_out.stat().st_size,
        inference_time_seconds=result.inference_time_seconds,
        rtf=result.rtf,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return serialize_generation(record)


@router.get("/history")
def list_history(db: Session = Depends(get_db)) -> dict:
    records = db.scalars(
        select(GenerationRecord).order_by(desc(GenerationRecord.created_at)).limit(200)
    ).all()
    return {"history": [serialize_generation(r) for r in records]}


@router.delete("/history/{record_id}")
def delete_history(record_id: str, db: Session = Depends(get_db)) -> dict:
    rec = db.get(GenerationRecord, record_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Generation record not found.")
    (settings.generations_dir / rec.filename).unlink(missing_ok=True)
    db.delete(rec)
    db.commit()
    return {"deleted": True, "id": record_id}
