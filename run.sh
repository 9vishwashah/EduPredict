#!/bin/bash
# EduPredict - one-click start (Mac / Linux):  bash run.sh
cd "$(dirname "$0")"
PY=$(command -v python3 || command -v python)
$PY -m pip install -r requirements.txt
cd backend
( sleep 5; (xdg-open http://127.0.0.1:5000 || open http://127.0.0.1:5000) >/dev/null 2>&1 ) &
$PY app.py
