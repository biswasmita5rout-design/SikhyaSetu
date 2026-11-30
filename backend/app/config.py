from pathlib import Path
import os
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")
DB_PATH = BASE_DIR / "sikhyasetu.db"
DATA_PATH = BASE_DIR / "data" / "learning_content.json"
DATABASE_URL = os.getenv("DATABASE_URL", "").strip() or f"sqlite:///{DB_PATH.as_posix()}"
IS_VERCEL_DEPLOYMENT = (
    os.getenv("VERCEL") == "1"
    and os.getenv("VERCEL_ENV", "development") in {"preview", "production"}
)

if IS_VERCEL_DEPLOYMENT and DATABASE_URL.startswith("sqlite:"):
    raise RuntimeError("Set DATABASE_URL to a persistent PostgreSQL database for Vercel deployments.")
