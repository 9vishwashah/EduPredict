@echo off
REM EduPredict - run all automated tests (backend + website script).
cd /d "%~dp0"
where python >nul 2>nul && (set PY=python) || (set PY=py)
echo === Backend + database tests ===
%PY% tests\test_api.py || goto :fail
echo.
echo === Website script tests (needs Node.js) ===
where node >nul 2>nul && (node tests\test_frontend.js || goto :fail) || echo Node.js not installed - skipped.
echo.
echo ALL TESTS PASSED
pause
exit /b 0
:fail
echo.
echo A TEST FAILED - see the message above.
pause
exit /b 1
