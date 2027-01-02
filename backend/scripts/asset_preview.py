"""Disposable loopback fixture for the asset and KT Chrome verifiers."""
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

import uvicorn
from sqlalchemy import select


def serve():
    directory = Path.cwd()
    if (directory.parent != Path(tempfile.gettempdir()).resolve()
            or not directory.name.startswith("visualiq-preview-") or any(directory.iterdir())):
        raise RuntimeError("Preview requires an empty temporary directory")
    password = sys.stdin.readline().strip()
    if len(password) < 32:
        raise RuntimeError("Missing ephemeral test password")
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    url = "sqlite:///preview.sqlite"
    os.environ.update(
        DATABASE_URL=url, POSTGRES_URL="", SQLITE_FALLBACK_URL=url, DEV_MODE="false",
        STORAGE_DIR="storage", SECRET_KEY=secrets.token_urlsafe(48), COOKIE_SECURE="false",
    )
    from app.database import Base, engine, SessionLocal
    from app.main import app
    from app.models import User
    from app.security import hash_password
    from app.seed import seed_demo_data

    assert engine.url.database == "preview.sqlite" and engine.dialect.name == "sqlite"
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        seed_demo_data(db)
        for user in db.scalars(select(User)):
            user.email = f"{user.role.replace('_', '-')}@example.com"
            user.password_hash = hash_password(password)
        db.commit()

    server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))

    def stop():
        sys.stdin.read()
        server.should_exit = True

    threading.Thread(target=stop, daemon=True).start()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        print(f"PORT={sock.getsockname()[1]}", flush=True)
        server.run(sockets=[sock])
    engine.dispose()


if __name__ == "__main__":
    if sys.argv[1:] == ["--serve"]:
        serve()
    else:
        # Keep cleanup outside the process that owns the scheduler and SQLite
        # handles. Windows can lock the file until the last worker exits.
        with tempfile.TemporaryDirectory(prefix="visualiq-preview-") as tmp:
            subprocess.run([sys.executable, str(Path(__file__).resolve()), "--serve"], cwd=tmp, check=True)
