"""One-command setup: python scripts/setup.py   (needs Python 3.12+ and Node 20.9+)"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
env = os.environ | {"NEXT_TELEMETRY_DISABLED": "1"}
local_node = ROOT / ".tools" / "node"
if local_node.exists():
    env["PATH"] = str(local_node) + os.pathsep + env["PATH"]


def run(*cmd, cwd=ROOT):
    print(">", *cmd, flush=True)
    subprocess.run([str(c) for c in cmd], cwd=cwd, env=env, check=True)


npm = shutil.which("npm", path=env["PATH"])
if not npm:
    sys.exit("Node.js was not found. Install it from https://nodejs.org and run this again.")
if not PY.exists():
    run(sys.executable, "-m", "venv", ".venv")
run(PY, "-m", "pip", "install", "-q", "-r", "requirements-dev.txt")
run(npm, "ci", "--no-audit", "--no-fund", cwd=ROOT / "frontend")
run(npm, "run", "build", cwd=ROOT / "frontend")
if not (ROOT / "data/processed/par_yields.parquet").exists():
    run(PY, "-m", "backend.datafeed.ingest")
print("\nReady. Start with: python scripts/start.py")
