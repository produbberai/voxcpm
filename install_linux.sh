#!/usr/bin/env bash
set -euo pipefail

echo "=== VoxCPM 2 AI Voice Cloning Studio — Linux Setup ==="
python3 -m venv venv
source venv/bin/activate
python -m pip install --upgrade pip

if command -v nvidia-smi >/dev/null 2>&1; then
  echo "NVIDIA GPU detected. Installing PyTorch with CUDA 12.4..."
  pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124
else
  echo "No NVIDIA GPU detected. Installing CPU-only PyTorch..."
  pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
fi

pip install -r requirements.txt
[ -f .env ] || cp .env.example .env

echo "Setup complete. Start the backend with ./run_linux.sh"
