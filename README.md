# VoxCPM Studio — AI Voice Cloning & Multilingual TTS

Production-ready voice cloning and speech synthesis studio powered by **OpenBMB VoxCPM 2 (`openbmb/VoxCPM2`)** with native **Khmer & English** support (30 languages total) and 48 kHz AudioVAE V2 output.

> **Responsible Use:** Only clone voices you own or have explicit permission to use. Both the frontend and backend enforce consent attestation on every voice upload and cloning request.

---

## Project Structure

```text
voxcpm-studio/
├── frontend/                  # React + Vite + Tailwind + shadcn/ui Studio UI
│   ├── src/
│   └── package.json
├── backend/                   # Real FastAPI + official VoxCPM 2 inference server
│   ├── api/routes.py
│   ├── audio/processor.py
│   ├── database/
│   │   ├── db.py
│   │   └── models.py
│   ├── models/voxcpm_engine.py
│   ├── services/system_service.py
│   ├── config.py
│   └── main.py
├── models/                    # Hugging Face cache / local VoxCPM 2 checkpoints
├── outputs/
│   ├── voices/                # Normalized 16 kHz mono reference WAV files
│   └── generations/           # Synthesized 48 kHz WAV outputs
├── requirements.txt
├── install_windows.bat
├── run_windows.bat
├── install_linux.sh
├── run_linux.sh
└── .env.example
```

---

## Hardware & Software Requirements

- **OS:** Windows 10/11 (64-bit) or Linux (Ubuntu 22.04+ / WSL2)
- **Python:** `3.10` – `3.12` (Python `3.10` recommended on Windows; `3.13` is not yet supported by some audio wheels)
- **GPU (Recommended):** NVIDIA RTX 3080 / 4070+ with **8 GB+ VRAM**, Driver `>= 535`, **CUDA 12.x**
- **CPU Fallback:** Supported via `VOXCPM_DEVICE=cpu` (significantly slower)
- **FFmpeg:** Required on `PATH` for MP3/FLAC/WebM decoding and pitch-preserving speed adjustment
- **Node.js:** `>= 20` (for running the studio frontend locally)

---

## 1. Windows 10/11 Installation

### Step A — Install FFmpeg
Open PowerShell and run:
```powershell
winget install Gyan.FFmpeg
```
Close and reopen your terminal, then verify:
```powershell
ffmpeg -version
```

### Step B — Verify NVIDIA CUDA
```powershell
nvidia-smi
```

### Step C — Install the Python Backend
Run the turnkey installer:
```powershell
.\install_windows.bat
```
Or manually:
```powershell
python -m venv venv
.\venv\Scripts\activate
python -m pip install --upgrade pip
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124
pip install -r requirements.txt
copy .env.example .env
```

### Step D — Download VoxCPM 2 Model Weights
Weights download automatically from Hugging Face (`openbmb/VoxCPM2`) into `./models/` on first synthesis, or pre-download them explicitly:
```powershell
python -c "from huggingface_hub import snapshot_download; snapshot_download('openbmb/VoxCPM2', local_dir='./models/VoxCPM2')"
```
To use the local checkpoint offline, set in `.env`:
```env
VOXCPM_LOCAL_PATH=./models/VoxCPM2
```

### Step E — Start the Backend
```powershell
.\run_windows.bat
```
Verify at `http://127.0.0.1:8000/docs` and `http://127.0.0.1:8000/api/system/status`.

---

## 2. Linux / WSL2 Installation

```bash
sudo apt update && sudo apt install -y ffmpeg python3-venv
chmod +x install_linux.sh run_linux.sh
./install_linux.sh
./run_linux.sh
```

---

## 3. Running the Frontend & Connecting to the Backend

```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000`, go to **Settings**, set **VoxCPM Backend URL** to `http://127.0.0.1:8000`, and click **Test Connection**.

If your GPU backend runs on a remote server or workstation, expose it securely (e.g., Tailscale, Cloudflare Tunnel, or HTTPS reverse proxy), add your frontend origin to `CORS_ORIGINS` in `.env`, and enter that URL in **Settings**.

---

## 4. Khmer & English Voice Cloning Tips

- VoxCPM 2 supports **30 languages including Khmer and English natively** without language tags.
- **Reference audio:** Use 5–15 seconds of clean, noise-free speech (WAV/MP3/FLAC) recorded close to the microphone.
- **Controllable Cloning:** Pass reference audio only (`reference_wav_path`) and optionally prepend style cues in parentheses, e.g. `(warm, calm tone)` or `(សំឡេងរហ័សបន្តិច រំភើប)`.
- **Ultimate / Hi-Fi Cloning:** Provide the exact transcript of your reference audio in **Prompt Transcript** so VoxCPM 2 runs continuation conditioning (`prompt_wav_path` + `prompt_text`).
- **Output:** Natively synthesized at **48 kHz** PCM 16-bit WAV.

---

## 5. Switching from SQLite to PostgreSQL

1. Install driver: `pip install psycopg2-binary`
2. Update `.env`:
   ```env
   DATABASE_URL=postgresql://user:password@localhost:5432/voxcpm_studio
   ```
3. Restart FastAPI; SQLAlchemy creates all tables automatically.

---

## 6. API Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/voice/upload` | Upload & analyze reference audio (requires consent) |
| `POST` | `/api/voice/clone` | Run real VoxCPM 2 voice cloning inference |
| `POST` | `/api/tts/generate` | Run VoxCPM 2 TTS or natural-language Voice Design |
| `GET` | `/api/voices` | List saved voice profiles |
| `PATCH` | `/api/voices/{id}` | Rename or update voice profile metadata |
| `DELETE` | `/api/voices/{id}` | Delete voice profile and audio file |
| `GET` | `/api/history` | List completed generations |
| `DELETE` | `/api/history/{id}` | Delete generation record and WAV output |
| `GET` | `/api/system/status` | Real GPU/VRAM/CUDA/CPU/RAM/model status |
| `POST` | `/api/system/load-model` | Preload VoxCPM 2 into GPU memory |
| `POST` | `/api/system/unload-model` | Unload model and free VRAM |

---

## 7. Windows Troubleshooting

- **Triton / `torch.compile` errors:** Keep `VOXCPM_DISABLE_OPTIMIZE=true` in `.env` (enabled automatically on Windows in `config.py`).
- **TorchCodec / audio backend errors:** Ensure FFmpeg is on `PATH`. The engine automatically calls `torchaudio.set_audio_backend("soundfile")` when available.
- **CUDA Out of Memory:** Keep `VOXCPM_LOAD_DENOISER=false` and close other GPU applications.
