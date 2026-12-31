"""Optional Bearer Token authentication dependency for FastAPI routes."""

from __future__ import annotations

import secrets

from fastapi import HTTPException, Request, status

from backend.config import settings


def verify_bearer_token(request: Request) -> None:
    """Enforce Authorization: Bearer <token> when API_BEARER_TOKEN is configured."""
    expected = settings.api_bearer_token.strip()
    if not expected:
        return

    auth_header = request.headers.get("authorization", "")
    if not auth_header.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token. Configure the matching token in Studio Settings.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    provided = auth_header[7:].strip()
    if not secrets.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
