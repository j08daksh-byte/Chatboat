import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    """Application settings loaded safely from environment variables."""

    APP_NAME: str = os.getenv("APP_NAME", "iTPRENEUR AI Assistant")
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
    DATABASE_URL: str = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'itpreneur_bot.db'}")
    UPLOAD_DIR: Path = BASE_DIR / "uploads"

    ADMIN_USERNAME: str = os.getenv("ADMIN_USERNAME", "admin").strip()
    ADMIN_PASSWORD: str = os.getenv("ADMIN_PASSWORD", "").strip()
    ADMIN_SECRET_KEY: str = os.getenv("ADMIN_SECRET_KEY", "").strip() or secrets.token_hex(32)


settings = Settings()
settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
