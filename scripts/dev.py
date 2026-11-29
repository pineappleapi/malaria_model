"""Build the classroom dashboard and serve it with the API from one local address."""

import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import venv


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    web = root / "web"
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        parser.exit(1, "Install Node.js 22.12 or later with npm, then run this command again.\n")
    python = root / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not python.exists():
        venv.create(root / ".venv", with_pip=True)
    probe = subprocess.run([python, "-c", "import malaria_sim, fastapi, uvicorn"], cwd=root,
                           capture_output=True)
    if probe.returncode:
        subprocess.run([python, "-m", "pip", "install", "-e", ".[api]"], cwd=root, check=True)
    fingerprint = hashlib.sha256((web / "package-lock.json").read_bytes()).hexdigest()
    stamp = web / "node_modules" / ".simulator-lock"
    if not stamp.is_file() or stamp.read_text().strip() != fingerprint:
        subprocess.run([npm, "ci"], cwd=web, check=True)
        stamp.write_text(fingerprint)
    subprocess.run([npm, "run", "build"], cwd=web, check=True)
    try:
        sys.exit(subprocess.call([python, "-m", "uvicorn", "api.main:app",
                                  "--host", "127.0.0.1", "--port", str(args.port)], cwd=root))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
