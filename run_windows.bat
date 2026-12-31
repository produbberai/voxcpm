@echo off
setlocal
if not exist "venv\Scripts\activate.bat" (
    echo [ERROR] Virtual environment not found. Run install_windows.bat first.
    pause
    exit /b 1
)

call venv\Scripts\activate.bat
set VOXCPM_DISABLE_OPTIMIZE=true
echo Starting VoxCPM 2 FastAPI Backend at http://127.0.0.1:8000
echo Interactive API docs: http://127.0.0.1:8000/docs
uvicorn backend.main:app --host 0.0.0.0 --port 8000
pause
