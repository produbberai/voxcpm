"""FastAPI entrypoint for the VoxCPM 2 AI Voice Cloning Studio backend."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.api.routes import router as api_router
from backend.config import settings
from backend.database.db import init_db
from backend.models.voxcpm_engine import voxcpm_engine

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.ensure_directories()
    init_db()
    logger.info("Database initialized at %s", settings.database_url)

    if settings.voxcpm_preload_model:
        try:
            voxcpm_engine.load()
        except Exception as exc:
            logger.warning("Startup model preload skipped due to error: %s", exc)
    yield
    voxcpm_engine.unload()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)
app.mount("/api/audio/voices", StaticFiles(directory=str(settings.voices_dir)), name="voices_audio")
app.mount(
    "/api/audio/generations",
    StaticFiles(directory=str(settings.generations_dir)),
    name="generations_audio",
)


@app.get("/")
def root() -> dict:
    return {
        "service": settings.app_name,
        "version": settings.app_version,
        "model": settings.resolved_model_source,
        "docs": "/docs",
    }
