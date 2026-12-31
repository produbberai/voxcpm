"""Real OpenBMB VoxCPM 2 inference engine with caching, chunking, and streaming support."""

from __future__ import annotations

import logging
import platform
import threading
import time
from collections.abc import Callable, Generator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from backend.audio.text_utils import parse_script_segments
from backend.config import settings

logger = logging.getLogger(__name__)


@dataclass
class SynthesisResult:
    wav_path: Path
    sample_rate: int
    duration_seconds: float
    inference_time_seconds: float
    rtf: float
    model_id: str


@dataclass
class StreamEvent:
    kind: str  # "progress" | "chunk" | "done" | "cancelled"
    chunk_index: int = 0
    total_chunks: int = 1
    segment_text: str = ""
    audio_chunk: np.ndarray | None = None
    sample_rate: int = 48000
    duration_seconds: float = 0.0
    inference_time_seconds: float = 0.0
    rtf: float = 0.0
    model_id: str = ""


class VoxCPMEngine:
    """Singleton wrapper around the official `voxcpm.VoxCPM` Python API."""

    def __init__(self) -> None:
        self._model: Any | None = None
        self._lock = threading.RLock()
        self._loaded_model_source: str | None = None
        self._active_device: str = "unloaded"
        self._last_error: str | None = None
        self._load_time_seconds: float | None = None

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    @property
    def sample_rate(self) -> int:
        if self._model is not None and hasattr(self._model, "tts_model"):
            return int(getattr(self._model.tts_model, "sample_rate", 48000))
        return 48000

    @property
    def active_device(self) -> str:
        return self._active_device

    @property
    def last_error(self) -> str | None:
        return self._last_error

    @property
    def load_time_seconds(self) -> float | None:
        return self._load_time_seconds

    def resolve_device(self) -> str:
        requested = settings.voxcpm_device.lower().strip()
        try:
            import torch

            if requested == "cpu":
                return "cpu"
            if requested == "cuda":
                if not torch.cuda.is_available():
                    raise RuntimeError("VOXCPM_DEVICE=cuda was set, but PyTorch reports CUDA is unavailable.")
                return "cuda"
            return "cuda" if torch.cuda.is_available() else "cpu"
        except ImportError as exc:
            raise RuntimeError(
                "PyTorch is not installed. Install torch/torchaudio with CUDA support first."
            ) from exc

    def load(self) -> None:
        with self._lock:
            if self._model is not None:
                return

            model_source = settings.resolved_model_source
            device = self.resolve_device()
            started = time.perf_counter()

            logger.info("Loading VoxCPM 2 model from '%s' on device '%s'...", model_source, device)

            try:
                try:
                    import torchaudio

                    if hasattr(torchaudio, "set_audio_backend"):
                        torchaudio.set_audio_backend("soundfile")
                except Exception as audio_exc:
                    logger.debug("torchaudio backend setup skipped: %s", audio_exc)

                from voxcpm import VoxCPM

                load_kwargs: dict[str, Any] = {
                    "load_denoiser": settings.voxcpm_load_denoiser,
                }
                if settings.voxcpm_disable_optimize or platform.system().lower() == "windows":
                    load_kwargs["optimize"] = False

                try:
                    model = VoxCPM.from_pretrained(model_source, device=device, **load_kwargs)
                except TypeError:
                    model = VoxCPM.from_pretrained(model_source, **load_kwargs)

                self._model = model
                self._loaded_model_source = model_source
                self._active_device = device
                self._last_error = None
                self._load_time_seconds = round(time.perf_counter() - started, 2)
                logger.info(
                    "VoxCPM 2 loaded in %.2fs (sample_rate=%d Hz, device=%s)",
                    self._load_time_seconds,
                    self.sample_rate,
                    self._active_device,
                )
            except Exception as exc:
                self._last_error = str(exc)
                logger.exception("Failed to load VoxCPM 2 model: %s", exc)
                raise RuntimeError(f"Failed to load VoxCPM 2 from '{model_source}': {exc}") from exc

    def unload(self) -> None:
        with self._lock:
            self._model = None
            self._loaded_model_source = None
            self._active_device = "unloaded"
            try:
                import gc
                import torch

                gc.collect()
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass
            logger.info("VoxCPM 2 model unloaded from memory.")

    def _compose_text(self, text: str, style_instruction: str = "") -> str:
        clean_text = text.strip()
        clean_style = style_instruction.strip()
        if not clean_text:
            raise ValueError("Target synthesis text cannot be empty.")
        if clean_style:
            if not (clean_style.startswith("(") and clean_style.endswith(")")):
                clean_style = f"({clean_style})"
            return f"{clean_style} {clean_text}"
        return clean_text

    def _build_gen_kwargs(
        self,
        *,
        text: str,
        style_instruction: str,
        reference_wav_path: Path | None,
        prompt_wav_path: Path | None,
        prompt_text: str | None,
        cfg_value: float,
        inference_timesteps: int,
        seed: int | None,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "text": self._compose_text(text, style_instruction),
            "cfg_value": max(0.5, min(5.0, float(cfg_value))),
            "inference_timesteps": max(4, min(32, int(inference_timesteps))),
        }
        if seed is not None:
            kwargs["seed"] = int(seed)
        if reference_wav_path is not None:
            if not reference_wav_path.exists():
                raise FileNotFoundError(f"Reference audio not found: {reference_wav_path}")
            kwargs["reference_wav_path"] = str(reference_wav_path)
        if prompt_wav_path is not None and prompt_text and prompt_text.strip():
            if not prompt_wav_path.exists():
                raise FileNotFoundError(f"Prompt audio not found: {prompt_wav_path}")
            kwargs["prompt_wav_path"] = str(prompt_wav_path)
            kwargs["prompt_text"] = prompt_text.strip()
        return kwargs

    def _call_generate(self, gen_kwargs: dict[str, Any]) -> np.ndarray:
        assert self._model is not None
        try:
            wav = self._model.generate(**gen_kwargs)
        except TypeError:
            if "seed" in gen_kwargs:
                trimmed = dict(gen_kwargs)
                trimmed.pop("seed", None)
                wav = self._model.generate(**trimmed)
            else:
                raise
        arr = np.asarray(wav, dtype=np.float32)
        return np.squeeze(arr) if arr.ndim > 1 else arr

    def synthesize(
        self,
        *,
        text: str,
        output_wav_path: Path,
        style_instruction: str = "",
        reference_wav_path: Path | None = None,
        prompt_wav_path: Path | None = None,
        prompt_text: str | None = None,
        cfg_value: float = 2.0,
        inference_timesteps: int = 10,
        seed: int | None = None,
        glossary: list[dict[str, str]] | None = None,
        max_chunk_chars: int = 240,
    ) -> SynthesisResult:
        """Synthesize full script with glossary expansion, [pause:Xs], and Khmer-aware chunking."""
        segments = parse_script_segments(text, glossary=glossary, max_chunk_chars=max_chunk_chars)
        if not segments:
            raise ValueError("Target synthesis text cannot be empty.")

        with self._lock:
            if self._model is None:
                self.load()
            sr = self.sample_rate
            started = time.perf_counter()
            pieces: list[np.ndarray] = []

            for seg in segments:
                if seg.kind == "pause":
                    silence = np.zeros(max(1, int(sr * seg.pause_seconds)), dtype=np.float32)
                    pieces.append(silence)
                else:
                    gen_kwargs = self._build_gen_kwargs(
                        text=seg.text,
                        style_instruction=style_instruction,
                        reference_wav_path=reference_wav_path,
                        prompt_wav_path=prompt_wav_path,
                        prompt_text=prompt_text,
                        cfg_value=cfg_value,
                        inference_timesteps=inference_timesteps,
                        seed=seed,
                    )
                    try:
                        pieces.append(self._call_generate(gen_kwargs))
                    except Exception as exc:
                        self._last_error = str(exc)
                        logger.exception("VoxCPM 2 inference error: %s", exc)
                        raise RuntimeError(f"VoxCPM 2 inference failed: {exc}") from exc

            wav_np = np.concatenate(pieces) if len(pieces) > 1 else pieces[0]
            elapsed = time.perf_counter() - started
            output_wav_path.parent.mkdir(parents=True, exist_ok=True)
            sf.write(str(output_wav_path), wav_np, sr, subtype="PCM_16")
            duration = float(wav_np.shape[0]) / float(sr) if sr > 0 else 0.0
            rtf = (elapsed / duration) if duration > 0 else 0.0

            return SynthesisResult(
                wav_path=output_wav_path,
                sample_rate=sr,
                duration_seconds=round(duration, 3),
                inference_time_seconds=round(elapsed, 3),
                rtf=round(rtf, 3),
                model_id=self._loaded_model_source or settings.resolved_model_source,
            )

    def synthesize_stream(
        self,
        *,
        text: str,
        output_wav_path: Path,
        style_instruction: str = "",
        reference_wav_path: Path | None = None,
        prompt_wav_path: Path | None = None,
        prompt_text: str | None = None,
        cfg_value: float = 2.0,
        inference_timesteps: int = 10,
        seed: int | None = None,
        glossary: list[dict[str, str]] | None = None,
        max_chunk_chars: int = 220,
        should_cancel: Callable[[], bool] | None = None,
    ) -> Generator[StreamEvent, None, None]:
        """Yield live audio chunks using VoxCPM2 `generate_streaming`, persisting final 48kHz WAV."""
        segments = parse_script_segments(text, glossary=glossary, max_chunk_chars=max_chunk_chars)
        if not segments:
            raise ValueError("Target synthesis text cannot be empty.")

        text_segments = [s for s in segments if s.kind == "text"]
        total_chunks = max(1, len(text_segments))

        with self._lock:
            if self._model is None:
                self.load()
            assert self._model is not None
            sr = self.sample_rate
            started = time.perf_counter()
            collected: list[np.ndarray] = []
            text_idx = 0

            for seg in segments:
                if should_cancel and should_cancel():
                    yield StreamEvent(kind="cancelled", chunk_index=text_idx, total_chunks=total_chunks)
                    return

                if seg.kind == "pause":
                    silence = np.zeros(max(1, int(sr * seg.pause_seconds)), dtype=np.float32)
                    collected.append(silence)
                    yield StreamEvent(
                        kind="chunk",
                        chunk_index=text_idx,
                        total_chunks=total_chunks,
                        segment_text=f"[pause:{seg.pause_seconds}s]",
                        audio_chunk=silence,
                        sample_rate=sr,
                    )
                    continue

                text_idx += 1
                yield StreamEvent(
                    kind="progress",
                    chunk_index=text_idx,
                    total_chunks=total_chunks,
                    segment_text=seg.text,
                    sample_rate=sr,
                )

                gen_kwargs = self._build_gen_kwargs(
                    text=seg.text,
                    style_instruction=style_instruction,
                    reference_wav_path=reference_wav_path,
                    prompt_wav_path=prompt_wav_path,
                    prompt_text=prompt_text,
                    cfg_value=cfg_value,
                    inference_timesteps=inference_timesteps,
                    seed=seed,
                )

                if hasattr(self._model, "generate_streaming"):
                    try:
                        stream_iter = self._model.generate_streaming(**gen_kwargs)
                    except TypeError:
                        trimmed = dict(gen_kwargs)
                        trimmed.pop("seed", None)
                        stream_iter = self._model.generate_streaming(**trimmed)

                    for raw_chunk in stream_iter:
                        if should_cancel and should_cancel():
                            yield StreamEvent(
                                kind="cancelled", chunk_index=text_idx, total_chunks=total_chunks
                            )
                            return
                        chunk_np = np.asarray(raw_chunk, dtype=np.float32)
                        if chunk_np.ndim > 1:
                            chunk_np = np.squeeze(chunk_np)
                        if chunk_np.size == 0:
                            continue
                        collected.append(chunk_np)
                        yield StreamEvent(
                            kind="chunk",
                            chunk_index=text_idx,
                            total_chunks=total_chunks,
                            segment_text=seg.text,
                            audio_chunk=chunk_np,
                            sample_rate=sr,
                        )
                else:
                    chunk_np = self._call_generate(gen_kwargs)
                    collected.append(chunk_np)
                    yield StreamEvent(
                        kind="chunk",
                        chunk_index=text_idx,
                        total_chunks=total_chunks,
                        segment_text=seg.text,
                        audio_chunk=chunk_np,
                        sample_rate=sr,
                    )

            wav_np = np.concatenate(collected) if len(collected) > 1 else collected[0]
            elapsed = time.perf_counter() - started
            output_wav_path.parent.mkdir(parents=True, exist_ok=True)
            sf.write(str(output_wav_path), wav_np, sr, subtype="PCM_16")
            duration = float(wav_np.shape[0]) / float(sr) if sr > 0 else 0.0
            rtf = (elapsed / duration) if duration > 0 else 0.0

            yield StreamEvent(
                kind="done",
                chunk_index=total_chunks,
                total_chunks=total_chunks,
                sample_rate=sr,
                duration_seconds=round(duration, 3),
                inference_time_seconds=round(elapsed, 3),
                rtf=round(rtf, 3),
                model_id=self._loaded_model_source or settings.resolved_model_source,
            )


voxcpm_engine = VoxCPMEngine()
