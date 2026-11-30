import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app

if os.getenv("VERCEL") == "1":
    frontend_dist = ROOT_DIR / "frontend" / "dist"
    app.frontend("/", directory=str(frontend_dist), fallback="index.html")
