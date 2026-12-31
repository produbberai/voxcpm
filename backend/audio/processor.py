"""Real audio preprocessing and acoustic analysis using FFmpeg, librosa, and soundfile."""

from __future__ import annotations

import logging
import math
import shutil
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

logger = logging.getLogger(__name__)


@dataclass
class AudioAnalysis:
    duration_seconds: float
    sample_rate: int
    channels: int
    rms_db: float
    peak_db: float
    silence_ratio: float
    clipping_ratio: float
    estimated_f0_hz: float | None
    advisories: list[str]

    def to_dict(self) -> dict:
        return asdict(self)


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None


def convert_to_conditioning_wav(
    input_path: Path,
    output_path: Path,
    target_sample_rate: int = 16000,
) -> Path:
    """Convert any uploaded/recorded audio into clean mono PCM 16-bit WAV for VoxCPM 2."""
    output_path.parent.mkdir(parents=True, exist_ok=True)

    if ffmpeg_available():
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(input_path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            str(target_sample_rate),
            "-c:a",
            "pcm_s16le",
            str(output_path),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode != 0:
            logger.error("FFmpeg conversion failed: %s", result.stderr)
            raise RuntimeError(f"FFmpeg failed to decode audio: {result.stderr.strip()[:400]}")
        return output_path

    # Fallback using librosa + soundfile when FFmpeg is absent
    y, _ = librosa.load(str(input_path), sr=target_sample_rate, mono=True)
    sf.write(str(output_path), y, target_sample_rate, subtype="PCM_16")
    return output_path


def apply_speed_adjustment(
    input_wav: Path,
    output_wav: Path,
    speed: float,
    sample_rate: int,
) -> Path:
    """Time-stretch audio while preserving pitch using FFmpeg atempo or librosa fallback."""
    speed = max(0.5, min(2.0, float(speed)))
    if abs(speed - 1.0) < 0.01:
        if input_wav != output_wav:
            shutil.copyfile(input_wav, output_wav)
        return output_wav

    if ffmpeg_available():
        # Build chained atempo filters for arbitrary ratios in [0.5, 2.0]
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(input_wav),
            "-filter:a",
            f"atempo={speed:.3f}",
            "-ar",
            str(sample_rate),
            "-c:a",
            "pcm_s16le",
            str(output_wav),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode == 0:
            return output_wav
        logger.warning("FFmpeg atempo failed, falling back to librosa: %s", result.stderr)

    y, sr = sf.read(str(input_wav), dtype="float32")
    if y.ndim > 1:
        y = np.mean(y, axis=1)
    stretched = librosa.effects.time_stretch(y, rate=speed)
    sf.write(str(output_wav), stretched, sr, subtype="PCM_16")
    return output_wav


def analyze_audio(file_path: Path) -> AudioAnalysis:
    """Extract duration, sample rate, loudness, silence, clipping, and median pitch."""
    info = sf.info(str(file_path))
    data, sr = sf.read(str(file_path), dtype="float32", always_2d=True)
    mono = np.mean(data, axis=1)

    if mono.size == 0:
        raise ValueError("Audio file contains no samples.")

    duration = float(info.duration)
    rms = float(np.sqrt(np.mean(np.square(mono))))
    peak = float(np.max(np.abs(mono)))
    rms_db = round(20.0 * math.log10(max(rms, 1e-6)), 2)
    peak_db = round(20.0 * math.log10(max(peak, 1e-6)), 2)

    # Silence ratio based on frame energy < -40 dB
    frame_len = min(1024, mono.size)
    hop_len = max(1, frame_len // 2)
    frames = librosa.util.frame(mono, frame_length=frame_len, hop_length=hop_len) if mono.size >= frame_len else mono[:, None]
    frame_rms = np.sqrt(np.mean(np.square(frames), axis=0))
    silence_ratio = float(np.mean(frame_rms < 0.01))
    clipping_ratio = float(np.mean(np.abs(mono) >= 0.995))

    # Median pitch estimation (guarded for short or unvoiced clips)
    estimated_f0: float | None = None
    if duration >= 0.4:
        try:
            f0 = librosa.yin(mono, fmin=65, fmax=500, sr=sr)
            voiced = f0[np.isfinite(f0) & (f0 > 65) & (f0 < 500)]
            if voiced.size > 0:
                estimated_f0 = round(float(np.median(voiced)), 1)
        except Exception as exc:
            logger.debug("Pitch estimation skipped: %s", exc)

    advisories: list[str] = []
    if duration < 3.0:
        advisories.append("Reference is under 3 seconds. Aim for 5–15 seconds of clear speech for optimal cloning fidelity.")
    elif duration > 30.0:
        advisories.append("Reference exceeds 30 seconds. Trimming to the cleanest 5–15 seconds improves speaker focus.")
    if rms_db < -28.0:
        advisories.append("Input level is quiet. Record closer to the microphone or normalize gain before cloning.")
    if clipping_ratio > 0.01:
        advisories.append("Digital clipping detected. Lower microphone input gain to prevent distortion in cloned speech.")
    if silence_ratio > 0.45:
        advisories.append("High silence ratio detected. Trimming leading/trailing pauses produces tighter rhythm.")

    return AudioAnalysis(
        duration_seconds=round(duration, 3),
        sample_rate=int(sr),
        channels=int(info.channels),
        rms_db=rms_db,
        peak_db=peak_db,
        silence_ratio=round(silence_ratio, 3),
        clipping_ratio=round(clipping_ratio, 4),
        estimated_f0_hz=estimated_f0,
        advisories=advisories,
    )
