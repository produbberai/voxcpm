"""Live host CPU, RAM, FFmpeg, CUDA, and GPU VRAM telemetry service."""

from __future__ import annotations

import platform
import shutil

import psutil

from backend.config import settings
from backend.models.voxcpm_engine import voxcpm_engine


def get_gpu_status() -> dict:
    """Query CUDA availability and live GPU utilization/VRAM via PyTorch and NVML."""
    gpu_info = {
        "cuda_available": False,
        "device_count": 0,
        "device_name": None,
        "utilization_percent": None,
        "vram_used_mb": None,
        "vram_total_mb": None,
        "vram_percent": None,
        "driver_version": None,
    }

    try:
        import torch

        if torch.cuda.is_available():
            gpu_info["cuda_available"] = True
            gpu_info["device_count"] = torch.cuda.device_count()
            gpu_info["device_name"] = torch.cuda.get_device_name(0)
            props = torch.cuda.get_device_properties(0)
            total_mb = round(props.total_memory / (1024 * 1024), 1)
            used_mb = round(torch.cuda.memory_allocated(0) / (1024 * 1024), 1)
            gpu_info["vram_total_mb"] = total_mb
            gpu_info["vram_used_mb"] = used_mb
            gpu_info["vram_percent"] = round((used_mb / total_mb) * 100.0, 1) if total_mb > 0 else 0.0
    except Exception:
        pass

    try:
        import pynvml

        pynvml.nvmlInit()
        handle = pynvml.nvmlDeviceGetHandleByIndex(0)
        util = pynvml.nvmlDeviceGetUtilizationRates(handle)
        mem = pynvml.nvmlDeviceGetMemoryInfo(handle)
        gpu_info["cuda_available"] = True
        gpu_info["device_name"] = gpu_info["device_name"] or pynvml.nvmlDeviceGetName(handle)
        gpu_info["utilization_percent"] = float(util.gpu)
        gpu_info["vram_used_mb"] = round(mem.used / (1024 * 1024), 1)
        gpu_info["vram_total_mb"] = round(mem.total / (1024 * 1024), 1)
        gpu_info["vram_percent"] = round((mem.used / mem.total) * 100.0, 1) if mem.total > 0 else 0.0
        gpu_info["driver_version"] = pynvml.nvmlSystemGetDriverVersion()
        pynvml.nvmlShutdown()
    except Exception:
        pass

    return gpu_info


def get_system_status() -> dict:
    """Return real-time backend, model, GPU, CPU, RAM, and FFmpeg status."""
    vm = psutil.virtual_memory()
    return {
        "backend_online": True,
        "backend_type": "fastapi-voxcpm2",
        "backend_version": settings.app_version,
        "platform": platform.platform(),
        "python_version": platform.python_version(),
        "ffmpeg_available": shutil.which("ffmpeg") is not None,
        "model": {
            "id": settings.resolved_model_source,
            "loaded": voxcpm_engine.is_loaded,
            "active_device": voxcpm_engine.active_device,
            "sample_rate": voxcpm_engine.sample_rate,
            "load_time_seconds": voxcpm_engine.load_time_seconds,
            "last_error": voxcpm_engine.last_error,
        },
        "gpu": get_gpu_status(),
        "host": {
            "cpu_percent": psutil.cpu_percent(interval=None),
            "cpu_cores": psutil.cpu_count(logical=True),
            "ram_used_gb": round(vm.used / (1024 ** 3), 2),
            "ram_total_gb": round(vm.total / (1024 ** 3), 2),
            "ram_percent": vm.percent,
        },
    }
