@echo off
REM EduPredict - one-click start (Windows). Double-click this file.
cd /d "%~dp0"
where python >nul 2>nul && (set PY=python) || (set PY=py)
echo Installing libraries (first time only, needs internet)...
%PY% -m pip install -r requirements.txt
echo.
echo Starting EduPredict... your browser will open in a few seconds.
echo Demo login: demo@edupredict.local / demo1234
start "" cmd /c "timeout /t 6 >nul & start http://127.0.0.1:5000"
cd backend
%PY% app.py
pause
