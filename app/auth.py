import base64
import hashlib
import hmac
import json
import time
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.config import settings

security = HTTPBearer(auto_error=False)


class AdminAuthService:
    """Stateless HMAC-SHA256 token authentication for the Admin Portal."""

    TOKEN_TTL_SECONDS = 60 * 60 * 8  # 8 hours

    @staticmethod
    def verify_credentials(username: str, password: str) -> bool:
        if not settings.ADMIN_PASSWORD:
            return False
        user_ok = hmac.compare_digest(username.strip(), settings.ADMIN_USERNAME)
        pass_ok = hmac.compare_digest(password, settings.ADMIN_PASSWORD)
        return user_ok and pass_ok

    @classmethod
    def create_token(cls, username: str) -> str:
        payload = {
            "sub": username,
            "exp": int(time.time()) + cls.TOKEN_TTL_SECONDS,
        }
        payload_b64 = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
        sig = hmac.new(
            settings.ADMIN_SECRET_KEY.encode(),
            payload_b64.encode(),
            hashlib.sha256,
        ).hexdigest()
        return f"{payload_b64}.{sig}"

    @classmethod
    def verify_token(cls, token: str) -> str:
        try:
            payload_b64, sig = token.split(".", 1)
            expected_sig = hmac.new(
                settings.ADMIN_SECRET_KEY.encode(),
                payload_b64.encode(),
                hashlib.sha256,
            ).hexdigest()
            if not hmac.compare_digest(sig, expected_sig):
                raise ValueError("Invalid signature")

            payload = json.loads(base64.urlsafe_b64decode(payload_b64.encode()).decode())
            if int(payload.get("exp", 0)) < int(time.time()):
                raise ValueError("Token expired")

            return str(payload["sub"])
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Admin authentication required or session expired.",
            ) from exc


def require_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> str:
    """FastAPI dependency protecting admin-only endpoints."""
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Admin login required.",
        )
    return AdminAuthService.verify_token(credentials.credentials)
