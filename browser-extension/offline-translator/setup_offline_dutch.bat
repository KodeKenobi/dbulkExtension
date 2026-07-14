@echo off
setlocal

python -m pip install -r requirements.txt
if errorlevel 1 goto :fail

python install_dutch_model.py
if errorlevel 1 goto :fail

echo.
echo Dutch offline model installed successfully.
echo Run: python server.py
exit /b 0

:fail
echo.
echo Setup failed. Review the error above.
exit /b 1
