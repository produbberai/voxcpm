"""Optional real Whisper ASR transcription service for Hi-Fi voice cloning."""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any

from backend.config import settings

logger = logging.getLogger(__name__)


class WhisperTranscriber:
    """Lazy-loading Whisper transcriber using faster-whisper (preferred) or openai-whisper."""

    def __init__(self) -> None:
        self._backend: str | None = None
        self._model: Any | None = None
        self._lock = threading.Lock()

    def available_backend(self) -> str | None:
        try:
            import faster_whisper  # noqa: F401

            return "faster-whisper"
        except ImportError:
            pass
        try:
            import whisper  # noqa: F401

            return "openai-whisper"
        except ImportError:
            pass
        return None

    def transcribe(self, wav_path: Path, language: str | None = None) -> dict[str, Any]:
        if not wav_path.exists():
            raise FileNotFoundError(f"Audio file not found: {wav_path}")

        lang = language.strip().lower() if language else None
        if lang in ("", "auto", "multilingual"):
            lang = None

        with self._lock:
            if self._model is None:
                backend = self.available_backend()
                if backend is None:
                    raise RuntimeError(
                        "Whisper is not installed. Install with: pip install faster-whisper "
                        "(or pip install openai-whisper)."
                    )
                model_size = settings.whisper_model_size
                if backend == "faster-whisper":
                    from faster_whisper import WhisperModel

                    device = "cpu"
                    compute_type = "int8"
                    try:
                        import torch

                        if torch.cuda.is_available():
                            device = "cuda"
                            compute_type = "float16"
                    except Exception:
                        pass
                    logger.info("Loading faster-whisper '%s' on %s (%s)", model_size, device, compute_type)
                    self._model = WhisperModel(model_size, device=device, compute_type=compute_type)
                else:
                    import whisper

                    logger.info("Loading openai-whisper '%s'", model_size)
                    self._model = whisper.load_model(model_size)
                self._backend = backend

            if self._backend == "faster-whisper":
                segments, info = self._model.transcribe(str(wav_path), language=lang, vad_filter=True)
                text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
                return {
                    "text": text,
                    "language": getattr(info, "language", lang or "auto"),
                    "backend": "faster-whisper",
                    "model": settings.whisper_model_size,
                }
            else:
                result = self._model.transcribe(str(wav_path), language=lang)
                return {
                    "text": str(result.get("text", "")).strip(),
                    "language": str(result.get("language", lang or "auto")),
                    "backend": "openai-whisper",
                    "model": settings.whisper_model_size,
                }


transcriber = WhisperTranscriber()
