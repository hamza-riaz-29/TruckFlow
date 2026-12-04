"""Application configuration loaded from environment variables (.env)."""
import os
from dotenv import load_dotenv

load_dotenv()


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


class Settings:
    MONGO_URI: str = os.getenv("MONGO_URI", "mongodb://localhost:27017")
    MONGO_DB: str = os.getenv("MONGO_DB", "truck_dispatch")

    JWT_SECRET: str = os.getenv("JWT_SECRET", "change-this-secret-in-production")
    JWT_ALGORITHM: str = "HS256"
    TOKEN_HOURS: int = int(os.getenv("TOKEN_HOURS", "12"))
    REMEMBER_ME_DAYS: int = int(os.getenv("REMEMBER_ME_DAYS", "30"))

    CORS_ORIGINS: list[str] = [o.strip() for o in os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]

    SUPERADMIN_NAME: str = os.getenv("SUPERADMIN_NAME", "Super Admin")
    SUPERADMIN_EMAIL: str = os.getenv("SUPERADMIN_EMAIL", "admin@truckflow.com").lower()
    SUPERADMIN_PASSWORD: str = os.getenv("SUPERADMIN_PASSWORD", "Admin@12345")

    SEED_DEMO_DATA: bool = _bool("SEED_DEMO_DATA", True)
    # Use OSRM public routing API for real road routes; falls back to straight-line estimate.
    USE_OSRM: bool = _bool("USE_OSRM", True)
    OSRM_URL: str = os.getenv("OSRM_URL", "https://router.project-osrm.org")
    # Use OpenStreetMap Nominatim to geocode places not in the built-in city list.
    USE_NOMINATIM: bool = _bool("USE_NOMINATIM", True)
    # In development the forgot-password endpoint returns the reset link (no email server configured).
    DEV_SHOW_RESET_LINK: bool = _bool("DEV_SHOW_RESET_LINK", True)
    FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:5173")


settings = Settings()
