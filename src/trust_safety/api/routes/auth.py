"""Moderator login endpoint issuing bearer access tokens."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from trust_safety.api.dependencies import get_session
from trust_safety.api.schemas.auth import LoginRequest, TokenResponse
from trust_safety.services import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post(
    "/token",
    response_model=TokenResponse,
    responses={
        401: {"description": "Invalid username or password"},
        500: {
            "description": (
                "Unexpected server error or missing token configuration"
            )
        },
    },
)
def login(
    request: LoginRequest, session: Session = Depends(get_session)
) -> TokenResponse:
    try:
        issued = auth_service.authenticate_moderator(
            session, request.username, request.password
        )
    except auth_service.AuthenticationError as error:
        raise HTTPException(
            status_code=401,
            detail=str(error),
            headers={"WWW-Authenticate": "Bearer"},
        ) from error
    return TokenResponse(
        access_token=issued.access_token, token_type=issued.token_type
    )
