"""App configuration. Uses SQLite by default so you can start immediately;
switch to PostgreSQL by setting DATABASE_URL, e.g.
  postgresql://postgres:yourpassword@localhost:5432/edupredict
(PowerShell:  $env:DATABASE_URL="postgresql://postgres:pw@localhost:5432/edupredict")
"""
import os
import secrets
from pathlib import Path

INSTANCE_DIR = Path(__file__).resolve().parent / "instance"


def _secret_key():
    """SECRET_KEY signs the login tokens. Use the environment variable if set,
    otherwise create a random key once and keep it in instance/secret_key."""
    if os.getenv("SECRET_KEY"):
        return os.environ["SECRET_KEY"]
    INSTANCE_DIR.mkdir(exist_ok=True)
    f = INSTANCE_DIR / "secret_key"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
    return f.read_text().strip()


class Config:
    SQLALCHEMY_DATABASE_URI = os.getenv("DATABASE_URL", "sqlite:///edupredict.db")
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SECRET_KEY = _secret_key()
    TOKEN_HOURS = int(os.getenv("TOKEN_HOURS", "24"))   # how long a login lasts
    AUTO_SEED = os.getenv("AUTO_SEED", "1") == "1"      # add demo data on first start
