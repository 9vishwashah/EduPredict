"""Login / register with JSON Web Tokens (Member 1).

The browser sends   Authorization: Bearer <token>   with every protected request.
A token is valid for TOKEN_HOURS hours (config.py). Passwords are stored only as hashes.
"""
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt
from flask import current_app, g, jsonify, request


def make_token(user):
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user.id), "email": user.email, "iat": now,
               "exp": now + timedelta(hours=current_app.config.get("TOKEN_HOURS", 24))}
    return jwt.encode(payload, current_app.config["SECRET_KEY"], algorithm="HS256")


def read_token(token):
    """Returns the user id inside a valid token, else None."""
    try:
        data = jwt.decode(token, current_app.config["SECRET_KEY"], algorithms=["HS256"])
        return int(data["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def current_user():
    """The logged-in user for this request, or None."""
    if "user" in g:
        return g.user
    from services import db_service as dbs
    g.user = None
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        uid = read_token(header[7:].strip())
        if uid is not None:
            g.user = dbs.get_user(uid)
    return g.user


def login_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if current_user() is None:
            return jsonify(error="Please log in to continue", auth_required=True), 401
        return fn(*a, **kw)
    return wrapper
