"""One-command start: python scripts/start.py [port]   then open http://127.0.0.1:8000"""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
if not PY.exists() or not (ROOT / "frontend/out/index.html").exists():
    sys.exit("Run python scripts/setup.py first.")
port = sys.argv[1] if len(sys.argv) > 1 else "8000"
print(f"Curve Lab: http://127.0.0.1:{port}  (Ctrl+C to stop)")
try:
    subprocess.run([str(PY), "-m", "uvicorn", "backend.api.main:app", "--host", "127.0.0.1", "--port", port], cwd=ROOT)
except KeyboardInterrupt:
    pass
