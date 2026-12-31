@echo off
setlocal
echo ===================================================
echo   VoxCPM 2 AI Voice Cloning Studio — Windows Setup
echo ===================================================

python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python 3.10-3.12 was not found on PATH.
    echo Please install Python 3.10.x from python.org and check "Add Python to PATH".
    pause
    exit /b 1
)

if not exist "venv" (
    echo Creating Python virtual environment...
    python -m venv venv
)

call venv\Scripts\activate.bat
python -m pip install --upgrade pip

echo.
echo Select your compute backend:
echo   [1] NVIDIA CUDA 12.4 (Recommended — RTX 30/40/50 series)
echo   [2] NVIDIA CUDA 12.1
echo   [3] CPU Only (Fallback — significantly slower)
set /p GPU_CHOICE="Enter choice (1/2/3): "

if "%GPU_CHOICE%"=="1" (
    pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124
) else if "%GPU_CHOICE%"=="2" (
    pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu121
) else (
    pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
)

echo.
echo Installing VoxCPM 2 and FastAPI backend dependencies...
pip install -r requirements.txt

if not exist ".env" (
    copy .env.example .env
)

where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo.
    echo [WARNING] FFmpeg was not detected on PATH.
    echo Install via winget: winget install Gyan.FFmpeg
)

echo.
echo Setup complete! Run run_windows.bat to start the backend on http://127.0.0.1:8000
pause
