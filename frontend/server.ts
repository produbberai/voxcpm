import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { ZipArchive } from 'archiver';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const OUTPUTS_DIR = path.resolve(__dirname, 'outputs');
const VOICES_DIR = path.join(OUTPUTS_DIR, 'voices');
const GENERATIONS_DIR = path.join(OUTPUTS_DIR, 'generations');
const STORE_PATH = path.join(DATA_DIR, 'studio.json');
const BLUEPRINT_DIR = path.resolve(__dirname, 'voxcpm-studio');

for (const dir of [DATA_DIR, OUTPUTS_DIR, VOICES_DIR, GENERATIONS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

interface AudioAnalysis {
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  rmsDb: number;
  peakDb: number;
  silenceRatio: number;
  clippingRatio: number;
  estimatedF0Hz: number | null;
  advisories: string[];
}

interface VoiceRecord {
  id: string;
  remoteVoiceId?: string | null;
  name: string;
  language: string;
  source: 'upload' | 'recording';
  description: string;
  promptTranscript: string;
  filename: string;
  originalFilename: string;
  fileSizeBytes: number;
  audioUrl: string;
  analysis: AudioAnalysis;
  consentConfirmed: boolean;
  consentTimestamp: string;
  createdAt: string;
  updatedAt: string;
}

interface GenerationRecord {
  id: string;
  mode: 'clone' | 'ultimate_clone' | 'tts' | 'voice_design';
  voiceId: string | null;
  voiceName: string;
  text: string;
  styleInstruction: string;
  language: string;
  modelId: string;
  cfgValue: number;
  inferenceTimesteps: number;
  speed: number;
  seed: number | null;
  filename: string;
  audioUrl: string;
  durationSeconds: number;
  sampleRate: number;
  fileSizeBytes: number;
  inferenceTimeSeconds: number;
  rtf: number;
  createdAt: string;
}

interface StudioSettings {
  backendUrl: string;
  defaultModelId: string;
  defaultCfgValue: number;
  defaultTimesteps: number;
  defaultLanguage: string;
  enableOptimizeWindows: boolean;
}

interface StudioStore {
  voices: VoiceRecord[];
  history: GenerationRecord[];
  settings: StudioSettings;
}

const DEFAULT_STORE: StudioStore = {
  voices: [],
  history: [],
  settings: {
    backendUrl: process.env.VOXCPM_BACKEND_URL || 'http://127.0.0.1:8000',
    defaultModelId: 'openbmb/VoxCPM2',
    defaultCfgValue: 2.0,
    defaultTimesteps: 10,
    defaultLanguage: 'auto',
    enableOptimizeWindows: false,
  },
};

function readStore(): StudioStore {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), 'utf-8');
      return structuredClone(DEFAULT_STORE);
    }
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<StudioStore>;
    return {
      voices: Array.isArray(parsed.voices) ? parsed.voices : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      settings: {
        ...DEFAULT_STORE.settings,
        ...(parsed.settings || {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

function writeStore(store: StudioStore): void {
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function sanitizeBackendUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Backend URL must start with http:// or https://');
  }
  return parsed.toString().replace(/\/+$/, '');
}

async function checkFfmpeg(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Convert uploaded audio into clean 16kHz mono PCM 16-bit WAV using FFmpeg.
 */
async function convertToMonoWav(inputPath: string, outputPath: string): Promise<void> {
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      outputPath,
    ],
    { timeout: 30000 }
  );
}

/**
 * Decode a PCM 16-bit mono WAV file directly and compute real acoustic metrics
 * (duration, sample rate, channels, RMS dB, peak dB, silence ratio, clipping ratio, rough F0 pitch).
 */
function analyzePcmWav(wavPath: string): AudioAnalysis {
  const buf = fs.readFileSync(wavPath);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') {
    throw new Error('Converted file is not a valid WAV container.');
  }

  let offset = 12;
  let channels = 1;
  let sampleRate = 16000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ') {
      channels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, buf.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0 || bitsPerSample !== 16) {
    throw new Error('Unsupported PCM WAV layout.');
  }

  const totalSamples = Math.floor(dataSize / 2);
  const frameCount = Math.floor(totalSamples / channels);
  const durationSeconds = sampleRate > 0 ? frameCount / sampleRate : 0;

  let sumSq = 0;
  let peak = 0;
  let clipped = 0;
  const mono = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let acc = 0;
    for (let c = 0; c < channels; c++) {
      const sample = buf.readInt16LE(dataOffset + (i * channels + c) * 2) / 32768;
      acc += sample;
    }
    const s = acc / channels;
    mono[i] = s;
    const abs = Math.abs(s);
    sumSq += s * s;
    if (abs > peak) peak = abs;
    if (abs >= 0.995) clipped++;
  }

  const rms = frameCount > 0 ? Math.sqrt(sumSq / frameCount) : 0;
  const rmsDb = Math.round(20 * Math.log10(Math.max(rms, 1e-6)) * 100) / 100;
  const peakDb = Math.round(20 * Math.log10(Math.max(peak, 1e-6)) * 100) / 100;
  const clippingRatio = frameCount > 0 ? Math.round((clipped / frameCount) * 10000) / 10000 : 0;

  // Silence ratio across 32ms windows (< -40 dBFS)
  const win = Math.max(1, Math.floor(sampleRate * 0.032));
  let silentWindows = 0;
  let totalWindows = 0;
  for (let start = 0; start + win <= frameCount; start += win) {
    let wSq = 0;
    for (let j = start; j < start + win; j++) {
      wSq += mono[j] * mono[j];
    }
    const wRms = Math.sqrt(wSq / win);
    if (wRms < 0.01) silentWindows++;
    totalWindows++;
  }
  const silenceRatio = totalWindows > 0 ? Math.round((silentWindows / totalWindows) * 1000) / 1000 : 0;

  // Lightweight autocorrelation F0 median estimator on voiced frames
  let estimatedF0Hz: number | null = null;
  if (durationSeconds >= 0.4) {
    const f0Estimates: number[] = [];
    const frameLen = Math.min(frameCount, Math.floor(sampleRate * 0.04));
    const minLag = Math.floor(sampleRate / 420);
    const maxLag = Math.min(frameLen - 1, Math.floor(sampleRate / 70));
    const hop = Math.floor(sampleRate * 0.08);

    for (let start = 0; start + frameLen <= frameCount; start += hop) {
      let e = 0;
      for (let i = 0; i < frameLen; i++) e += mono[start + i] * mono[start + i];
      if (Math.sqrt(e / frameLen) < 0.025) continue;

      let bestLag = -1;
      let bestCorr = 0;
      for (let lag = minLag; lag <= maxLag; lag++) {
        let corr = 0;
        let normA = 0;
        let normB = 0;
        for (let i = 0; i < frameLen - lag; i++) {
          const a = mono[start + i];
          const b = mono[start + i + lag];
          corr += a * b;
          normA += a * a;
          normB += b * b;
        }
        const score = normA > 0 && normB > 0 ? corr / Math.sqrt(normA * normB) : 0;
        if (score > bestCorr) {
          bestCorr = score;
          bestLag = lag;
        }
      }
      if (bestCorr > 0.62 && bestLag > 0) {
        f0Estimates.push(sampleRate / bestLag);
      }
    }

    if (f0Estimates.length >= 2) {
      f0Estimates.sort((a, b) => a - b);
      estimatedF0Hz = Math.round(f0Estimates[Math.floor(f0Estimates.length / 2)] * 10) / 10;
    }
  }

  const advisories: string[] = [];
  if (durationSeconds < 3.0) {
    advisories.push(
      'Reference is under 3 seconds. Aim for 5–15 seconds of clear speech for reliable speaker conditioning.'
    );
  } else if (durationSeconds > 30.0) {
    advisories.push(
      'Reference exceeds 30 seconds. Trimming to the cleanest 5–15 seconds produces more consistent timbre.'
    );
  }
  if (rmsDb < -28.0) {
    advisories.push('Input level is quiet. Move closer to the microphone or normalize gain before cloning.');
  }
  if (clippingRatio > 0.01) {
    advisories.push('Digital clipping detected. Lower microphone gain to avoid distortion in generated speech.');
  }
  if (silenceRatio > 0.45) {
    advisories.push('High silence ratio detected. Trimming leading/trailing pauses improves natural cadence.');
  }

  return {
    durationSeconds: Math.round(durationSeconds * 1000) / 1000,
    sampleRate,
    channels,
    rmsDb,
    peakDb,
    silenceRatio,
    clippingRatio,
    estimatedF0Hz,
    advisories,
  };
}

async function probeRemoteBackend(backendUrl: string, timeoutMs = 2500): Promise<{
  reachable: boolean;
  error: string | null;
  status: Record<string, unknown> | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${backendUrl}/api/system/status`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      return {
        reachable: false,
        error: `Backend responded with HTTP ${resp.status}`,
        status: null,
      };
    }
    const data = (await resp.json()) as Record<string, unknown>;
    return { reachable: true, error: null, status: data };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Connection timed out after ${timeoutMs}ms`
          : err.message
        : 'Unable to reach VoxCPM backend';
    return { reachable: false, error: msg, status: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ensure a locally saved voice profile exists on the connected FastAPI VoxCPM 2 backend.
 */
async function ensureVoiceSyncedToRemote(
  backendUrl: string,
  voice: VoiceRecord,
  store: StudioStore
): Promise<string> {
  if (voice.remoteVoiceId) {
    // Check if still present on remote backend
    try {
      const check = await fetch(`${backendUrl}/api/voices`);
      if (check.ok) {
        const list = (await check.json()) as { voices?: Array<{ id: string }> };
        if (list.voices?.some((v) => v.id === voice.remoteVoiceId)) {
          return voice.remoteVoiceId;
        }
      }
    } catch {
      // fall through to re-upload
    }
  }

  const localPath = path.join(VOICES_DIR, voice.filename);
  if (!fs.existsSync(localPath)) {
    throw new Error('Local reference audio file is missing on disk.');
  }

  const fileBytes = fs.readFileSync(localPath);
  const form = new FormData();
  form.append('file', new Blob([fileBytes], { type: 'audio/wav' }), voice.filename);
  form.append('name', voice.name);
  form.append('language', voice.language);
  form.append('source', voice.source);
  form.append('description', voice.description);
  form.append('prompt_transcript', voice.promptTranscript);
  form.append('consent_confirmed', voice.consentConfirmed ? 'true' : 'false');

  const resp = await fetch(`${backendUrl}/api/voice/upload`, {
    method: 'POST',
    body: form,
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Failed to sync voice to VoxCPM backend: ${errText}`);
  }

  const uploaded = (await resp.json()) as { id: string };
  const target = store.voices.find((v) => v.id === voice.id);
  if (target) {
    target.remoteVoiceId = uploaded.id;
    writeStore(store);
  }
  return uploaded.id;
}

async function downloadRemoteGeneration(
  backendUrl: string,
  remoteAudioUrl: string,
  localFilename: string
): Promise<{ localPath: string; fileSizeBytes: number }> {
  const fullUrl = remoteAudioUrl.startsWith('http')
    ? remoteAudioUrl
    : `${backendUrl}${remoteAudioUrl.startsWith('/') ? '' : '/'}${remoteAudioUrl}`;

  const resp = await fetch(fullUrl);
  if (!resp.ok) {
    throw new Error(`Failed to download generated audio from backend (HTTP ${resp.status}).`);
  }
  const arrayBuffer = await resp.arrayBuffer();
  const localPath = path.join(GENERATIONS_DIR, localFilename);
  fs.writeFileSync(localPath, Buffer.from(arrayBuffer));
  return { localPath, fileSizeBytes: fs.statSync(localPath).size };
}

function collectFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
  const out: string[] = [];
  if (!fs.existsSync(currentDir)) return out;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      if (['__pycache__', 'venv', 'node_modules', '.git'].includes(entry.name)) continue;
      out.push(...collectFilesRecursive(baseDir, full));
    } else {
      out.push(path.relative(baseDir, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

const ALLOWED_EXTS = new Set(['.wav', '.mp3', '.flac', '.ogg', '.webm', '.m4a']);
const upload = multer({
  dest: path.join(os.tmpdir(), 'voxcpm-uploads'),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ext || ALLOWED_EXTS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported audio format "${ext}". Allowed: WAV, MP3, FLAC, OGG, WebM, M4A.`));
    }
  },
});

async function startServer() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.use('/api/audio/voices', express.static(VOICES_DIR));
  app.use('/api/audio/generations', express.static(GENERATIONS_DIR));

  // ---------- Settings ----------
  app.get('/api/settings', (_req, res) => {
    const store = readStore();
    res.json({ settings: store.settings });
  });

  app.put('/api/settings', (req, res) => {
    try {
      const store = readStore();
      const body = req.body as Partial<StudioSettings>;
      if (typeof body.backendUrl === 'string') {
        store.settings.backendUrl = sanitizeBackendUrl(body.backendUrl);
      }
      if (typeof body.defaultModelId === 'string' && body.defaultModelId.trim()) {
        store.settings.defaultModelId = body.defaultModelId.trim();
      }
      if (typeof body.defaultCfgValue === 'number' && Number.isFinite(body.defaultCfgValue)) {
        store.settings.defaultCfgValue = Math.max(0.5, Math.min(5.0, body.defaultCfgValue));
      }
      if (typeof body.defaultTimesteps === 'number' && Number.isFinite(body.defaultTimesteps)) {
        store.settings.defaultTimesteps = Math.max(4, Math.min(32, Math.round(body.defaultTimesteps)));
      }
      if (typeof body.defaultLanguage === 'string') {
        store.settings.defaultLanguage = body.defaultLanguage;
      }
      if (typeof body.enableOptimizeWindows === 'boolean') {
        store.settings.enableOptimizeWindows = body.enableOptimizeWindows;
      }
      writeStore(store);
      res.json({ settings: store.settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings.' });
    }
  });

  app.post('/api/settings/test', async (req, res) => {
    try {
      const rawUrl = typeof req.body?.backendUrl === 'string' ? req.body.backendUrl : readStore().settings.backendUrl;
      const cleanUrl = sanitizeBackendUrl(rawUrl);
      const result = await probeRemoteBackend(cleanUrl, 4000);
      res.json({
        backendUrl: cleanUrl,
        reachable: result.reachable,
        error: result.error,
        status: result.status,
      });
    } catch (err) {
      res.status(400).json({
        reachable: false,
        error: err instanceof Error ? err.message : 'Invalid backend URL.',
        status: null,
      });
    }
  });

  // ---------- System Status ----------
  app.get('/api/system/status', async (_req, res) => {
    const store = readStore();
    const ffmpegOk = await checkFfmpeg();
    const totalMemGb = Math.round((os.totalmem() / 1024 ** 3) * 100) / 100;
    const freeMemGb = Math.round((os.freemem() / 1024 ** 3) * 100) / 100;
    const usedMemGb = Math.round((totalMemGb - freeMemGb) * 100) / 100;
    const memPercent = Math.round((usedMemGb / totalMemGb) * 1000) / 10;

    const remote = await probeRemoteBackend(store.settings.backendUrl, 2000);
    const remoteStatus = remote.status as
      | {
          model?: {
            id?: string;
            loaded?: boolean;
            active_device?: string;
            sample_rate?: number;
            load_time_seconds?: number | null;
            last_error?: string | null;
          };
          gpu?: {
            cuda_available?: boolean;
            device_count?: number;
            device_name?: string | null;
            utilization_percent?: number | null;
            vram_used_mb?: number | null;
            vram_total_mb?: number | null;
            vram_percent?: number | null;
            driver_version?: string | null;
          };
          host?: {
            cpu_percent?: number;
            cpu_cores?: number;
            ram_used_gb?: number;
            ram_total_gb?: number;
            ram_percent?: number;
          };
        }
      | null;

    res.json({
      backendOnline: remote.reachable,
      backendUrl: store.settings.backendUrl,
      backendError: remote.error,
      ffmpegAvailable: ffmpegOk,
      counts: {
        voices: store.voices.length,
        generations: store.history.length,
        totalGeneratedSeconds:
          Math.round(store.history.reduce((sum, item) => sum + item.durationSeconds, 0) * 10) / 10,
      },
      model: {
        id: remoteStatus?.model?.id || store.settings.defaultModelId,
        loaded: Boolean(remoteStatus?.model?.loaded),
        activeDevice: remoteStatus?.model?.active_device || 'offline',
        sampleRate: remoteStatus?.model?.sample_rate || 48000,
        loadTimeSeconds: remoteStatus?.model?.load_time_seconds ?? null,
        lastError: remoteStatus?.model?.last_error ?? null,
      },
      gpu: {
        cudaAvailable: Boolean(remoteStatus?.gpu?.cuda_available),
        deviceCount: remoteStatus?.gpu?.device_count ?? 0,
        deviceName: remoteStatus?.gpu?.device_name ?? null,
        utilizationPercent: remoteStatus?.gpu?.utilization_percent ?? null,
        vramUsedMb: remoteStatus?.gpu?.vram_used_mb ?? null,
        vramTotalMb: remoteStatus?.gpu?.vram_total_mb ?? null,
        vramPercent: remoteStatus?.gpu?.vram_percent ?? null,
        driverVersion: remoteStatus?.gpu?.driver_version ?? null,
      },
      host: {
        cpuPercent: remoteStatus?.host?.cpu_percent ?? null,
        cpuCores: remoteStatus?.host?.cpu_cores ?? os.cpus().length,
        ramUsedGb: remoteStatus?.host?.ram_used_gb ?? usedMemGb,
        ramTotalGb: remoteStatus?.host?.ram_total_gb ?? totalMemGb,
        ramPercent: remoteStatus?.host?.ram_percent ?? memPercent,
        platform: `${os.platform()} ${os.release()}`,
      },
    });
  });

  app.post('/api/system/load-model', async (_req, res) => {
    const store = readStore();
    try {
      const resp = await fetch(`${store.settings.backendUrl}/api/system/load-model`, {
        method: 'POST',
      });
      const data = await resp.json();
      res.status(resp.status).json(data);
    } catch {
      res.status(503).json({
        error: `Cannot reach VoxCPM 2 FastAPI backend at ${store.settings.backendUrl}. Start the Python GPU backend or configure its URL in Settings.`,
      });
    }
  });

  app.post('/api/system/unload-model', async (_req, res) => {
    const store = readStore();
    try {
      const resp = await fetch(`${store.settings.backendUrl}/api/system/unload-model`, {
        method: 'POST',
      });
      const data = await resp.json();
      res.status(resp.status).json(data);
    } catch {
      res.status(503).json({
        error: `Cannot reach VoxCPM 2 FastAPI backend at ${store.settings.backendUrl}.`,
      });
    }
  });

  // ---------- Voice Upload & Real Acoustic Analysis ----------
  app.post('/api/voice/upload', upload.single('file'), async (req, res) => {
    const tempFile = req.file?.path;
    try {
      const consent = String(req.body?.consent_confirmed ?? req.body?.consentConfirmed ?? '')
        .trim()
        .toLowerCase();
      if (consent !== 'true' && consent !== '1' && consent !== 'yes') {
        res.status(400).json({
          error:
            'Explicit permission confirmation is required. Only upload or clone voices you own or have permission to use.',
        });
        return;
      }

      if (!req.file || !tempFile) {
        res.status(400).json({ error: 'No audio file was provided.' });
        return;
      }

      const id = crypto.randomBytes(6).toString('hex');
      const filename = `${id}.wav`;
      const outPath = path.join(VOICES_DIR, filename);

      await convertToMonoWav(tempFile, outPath);
      const analysis = analyzePcmWav(outPath);
      const stat = fs.statSync(outPath);
      const now = new Date().toISOString();

      const voice: VoiceRecord = {
        id,
        remoteVoiceId: null,
        name: String(req.body?.name || '').trim() || path.parse(req.file.originalname).name || 'Untitled Voice',
        language: String(req.body?.language || 'multilingual').trim(),
        source: req.body?.source === 'recording' ? 'recording' : 'upload',
        description: String(req.body?.description || '').trim(),
        promptTranscript: String(req.body?.prompt_transcript || req.body?.promptTranscript || '').trim(),
        filename,
        originalFilename: req.file.originalname || filename,
        fileSizeBytes: stat.size,
        audioUrl: `/api/audio/voices/${filename}`,
        analysis,
        consentConfirmed: true,
        consentTimestamp: now,
        createdAt: now,
        updatedAt: now,
      };

      const store = readStore();
      store.voices.unshift(voice);
      writeStore(store);
      res.status(201).json(voice);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to process uploaded audio file.',
      });
    } finally {
      if (tempFile && fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
      }
    }
  });

  // ---------- Voice Library CRUD ----------
  app.get('/api/voices', (_req, res) => {
    const store = readStore();
    res.json({ voices: store.voices });
  });

  app.patch('/api/voices/:id', (req, res) => {
    const store = readStore();
    const voice = store.voices.find((v) => v.id === req.params.id);
    if (!voice) {
      res.status(404).json({ error: 'Voice profile not found.' });
      return;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      voice.name = req.body.name.trim().slice(0, 160);
    }
    if (typeof req.body?.description === 'string') {
      voice.description = req.body.description.trim();
    }
    if (typeof req.body?.promptTranscript === 'string') {
      voice.promptTranscript = req.body.promptTranscript.trim();
    }
    if (typeof req.body?.language === 'string' && req.body.language.trim()) {
      voice.language = req.body.language.trim();
    }
    voice.updatedAt = new Date().toISOString();
    writeStore(store);
    res.json(voice);
  });

  app.delete('/api/voices/:id', (req, res) => {
    const store = readStore();
    const idx = store.voices.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Voice profile not found.' });
      return;
    }
    const [removed] = store.voices.splice(idx, 1);
    const wavPath = path.join(VOICES_DIR, removed.filename);
    if (fs.existsSync(wavPath)) {
      fs.unlinkSync(wavPath);
    }
    writeStore(store);
    res.json({ deleted: true, id: removed.id });
  });

  // ---------- Voice Cloning (Proxies to Real VoxCPM 2 FastAPI Backend) ----------
  app.post('/api/voice/clone', async (req, res) => {
    const store = readStore();
    const {
      voiceId,
      text,
      styleInstruction = '',
      promptText = '',
      language = 'auto',
      cfgValue = 2.0,
      inferenceTimesteps = 10,
      speed = 1.0,
      seed = null,
      consentConfirmed = false,
    } = req.body || {};

    if (!consentConfirmed) {
      res.status(400).json({
        error: 'Explicit permission confirmation is required before cloning any voice.',
      });
      return;
    }

    if (!text || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Please enter the text you want to synthesize.' });
      return;
    }

    const voice = store.voices.find((v) => v.id === voiceId);
    if (!voice) {
      res.status(404).json({ error: 'Please upload or select a reference voice profile first.' });
      return;
    }

    const remoteCheck = await probeRemoteBackend(store.settings.backendUrl, 2500);
    if (!remoteCheck.reachable) {
      res.status(503).json({
        code: 'BACKEND_OFFLINE',
        error: `VoxCPM 2 GPU backend is not connected at ${store.settings.backendUrl}. Real voice cloning requires the Python FastAPI + openbmb/VoxCPM2 server. Open Settings to connect your backend or download the ready-to-run project bundle.`,
      });
      return;
    }

    try {
      const remoteVoiceId = await ensureVoiceSyncedToRemote(store.settings.backendUrl, voice, store);
      const cloneResp = await fetch(`${store.settings.backendUrl}/api/voice/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voice_id: remoteVoiceId,
          text: text.trim(),
          style_instruction: String(styleInstruction || ''),
          prompt_text: String(promptText || voice.promptTranscript || ''),
          language: String(language || 'auto'),
          cfg_value: Number(cfgValue),
          inference_timesteps: Number(inferenceTimesteps),
          speed: Number(speed),
          seed: seed === null || seed === '' || Number.isNaN(Number(seed)) ? null : Number(seed),
          consent_confirmed: true,
        }),
      });

      const payload = (await cloneResp.json()) as Record<string, unknown>;
      if (!cloneResp.ok) {
        res.status(cloneResp.status).json({
          error: String(payload.detail || payload.error || 'VoxCPM 2 backend cloning failed.'),
        });
        return;
      }

      const localId = String(payload.id || crypto.randomBytes(6).toString('hex'));
      const localFilename = `${localId}.wav`;
      const { fileSizeBytes } = await downloadRemoteGeneration(
        store.settings.backendUrl,
        String(payload.audioUrl),
        localFilename
      );

      const record: GenerationRecord = {
        id: localId,
        mode: (payload.mode as GenerationRecord['mode']) || 'clone',
        voiceId: voice.id,
        voiceName: voice.name,
        text: text.trim(),
        styleInstruction: String(styleInstruction || '').trim(),
        language: String(language || 'auto'),
        modelId: String(payload.modelId || store.settings.defaultModelId),
        cfgValue: Number(cfgValue),
        inferenceTimesteps: Number(inferenceTimesteps),
        speed: Number(speed),
        seed: seed === null || seed === '' || Number.isNaN(Number(seed)) ? null : Number(seed),
        filename: localFilename,
        audioUrl: `/api/audio/generations/${localFilename}`,
        durationSeconds: Number(payload.durationSeconds || 0),
        sampleRate: Number(payload.sampleRate || 48000),
        fileSizeBytes,
        inferenceTimeSeconds: Number(payload.inferenceTimeSeconds || 0),
        rtf: Number(payload.rtf || 0),
        createdAt: String(payload.createdAt || new Date().toISOString()),
      };

      const freshStore = readStore();
      freshStore.history.unshift(record);
      writeStore(freshStore);
      res.status(201).json(record);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to communicate with VoxCPM 2 backend.',
      });
    }
  });

  // ---------- Text-to-Speech (Proxies to Real VoxCPM 2 FastAPI Backend) ----------
  app.post('/api/tts/generate', async (req, res) => {
    const store = readStore();
    const {
      text,
      voiceId = null,
      voiceDesignPrompt = '',
      styleInstruction = '',
      language = 'auto',
      cfgValue = 2.0,
      inferenceTimesteps = 10,
      speed = 1.0,
      seed = null,
    } = req.body || {};

    if (!text || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Please enter text to synthesize.' });
      return;
    }

    const remoteCheck = await probeRemoteBackend(store.settings.backendUrl, 2500);
    if (!remoteCheck.reachable) {
      res.status(503).json({
        code: 'BACKEND_OFFLINE',
        error: `VoxCPM 2 GPU backend is not connected at ${store.settings.backendUrl}. Real speech synthesis requires the Python FastAPI + openbmb/VoxCPM2 server. Open Settings to connect your backend or download the ready-to-run project bundle.`,
      });
      return;
    }

    try {
      const voice = voiceId ? store.voices.find((v) => v.id === voiceId) || null : null;
      const remoteVoiceId = voice
        ? await ensureVoiceSyncedToRemote(store.settings.backendUrl, voice, store)
        : null;

      const ttsResp = await fetch(`${store.settings.backendUrl}/api/tts/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.trim(),
          voice_id: remoteVoiceId,
          voice_design_prompt: String(voiceDesignPrompt || ''),
          style_instruction: String(styleInstruction || ''),
          language: String(language || 'auto'),
          cfg_value: Number(cfgValue),
          inference_timesteps: Number(inferenceTimesteps),
          speed: Number(speed),
          seed: seed === null || seed === '' || Number.isNaN(Number(seed)) ? null : Number(seed),
        }),
      });

      const payload = (await ttsResp.json()) as Record<string, unknown>;
      if (!ttsResp.ok) {
        res.status(ttsResp.status).json({
          error: String(payload.detail || payload.error || 'VoxCPM 2 TTS generation failed.'),
        });
        return;
      }

      const localId = String(payload.id || crypto.randomBytes(6).toString('hex'));
      const localFilename = `${localId}.wav`;
      const { fileSizeBytes } = await downloadRemoteGeneration(
        store.settings.backendUrl,
        String(payload.audioUrl),
        localFilename
      );

      const record: GenerationRecord = {
        id: localId,
        mode: (payload.mode as GenerationRecord['mode']) || (voiceDesignPrompt ? 'voice_design' : 'tts'),
        voiceId: voice?.id ?? null,
        voiceName: voice?.name ?? 'Voice Design',
        text: text.trim(),
        styleInstruction: [voiceDesignPrompt, styleInstruction].filter(Boolean).join(' ').trim(),
        language: String(language || 'auto'),
        modelId: String(payload.modelId || store.settings.defaultModelId),
        cfgValue: Number(cfgValue),
        inferenceTimesteps: Number(inferenceTimesteps),
        speed: Number(speed),
        seed: seed === null || seed === '' || Number.isNaN(Number(seed)) ? null : Number(seed),
        filename: localFilename,
        audioUrl: `/api/audio/generations/${localFilename}`,
        durationSeconds: Number(payload.durationSeconds || 0),
        sampleRate: Number(payload.sampleRate || 48000),
        fileSizeBytes,
        inferenceTimeSeconds: Number(payload.inferenceTimeSeconds || 0),
        rtf: Number(payload.rtf || 0),
        createdAt: String(payload.createdAt || new Date().toISOString()),
      };

      const freshStore = readStore();
      freshStore.history.unshift(record);
      writeStore(freshStore);
      res.status(201).json(record);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to communicate with VoxCPM 2 backend.',
      });
    }
  });

  // ---------- History ----------
  app.get('/api/history', (_req, res) => {
    const store = readStore();
    res.json({ history: store.history });
  });

  app.delete('/api/history/:id', (req, res) => {
    const store = readStore();
    const idx = store.history.findIndex((h) => h.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Generation record not found.' });
      return;
    }
    const [removed] = store.history.splice(idx, 1);
    const wavPath = path.join(GENERATIONS_DIR, removed.filename);
    if (fs.existsSync(wavPath)) {
      fs.unlinkSync(wavPath);
    }
    writeStore(store);
    res.json({ deleted: true, id: removed.id });
  });

  // ---------- Exportable VoxCPM 2 Project Blueprint ----------
  app.get('/api/export/files', (_req, res) => {
    const files = collectFilesRecursive(BLUEPRINT_DIR);
    res.json({
      files: files.map((relPath) => {
        const stat = fs.statSync(path.join(BLUEPRINT_DIR, relPath));
        return { path: relPath, sizeBytes: stat.size };
      }),
    });
  });

  app.get('/api/export/file', (req, res) => {
    const relPath = String(req.query.path || '');
    const resolved = path.resolve(BLUEPRINT_DIR, relPath);
    if (!relPath || !resolved.startsWith(BLUEPRINT_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const content = fs.readFileSync(resolved, 'utf-8');
    res.json({ path: relPath, content });
  });

  app.get('/api/export/project', (_req, res) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="voxcpm-studio.zip"');

    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on('error', (err: Error) => {
      console.error('Archive error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to build project archive.' });
      }
    });

    archive.pipe(res);

    // Include complete FastAPI + VoxCPM 2 backend, installers, README, requirements.txt
    if (fs.existsSync(BLUEPRINT_DIR)) {
      archive.directory(BLUEPRINT_DIR, 'voxcpm-studio');
    }

    // Include frontend source cleanly under voxcpm-studio/frontend/
    const frontendItems = ['src', 'index.html', 'package.json', 'tsconfig.json', 'vite.config.ts', '.env.example'];
    for (const item of frontendItems) {
      const full = path.join(__dirname, item);
      if (!fs.existsSync(full)) continue;
      if (fs.statSync(full).isDirectory()) {
        archive.directory(full, `voxcpm-studio/frontend/${item}`);
      } else {
        archive.file(full, { name: `voxcpm-studio/frontend/${item}` });
      }
    }

    // Include server.ts proxy bridge for standalone Node hosting if desired
    const serverFile = path.join(__dirname, 'server.ts');
    if (fs.existsSync(serverFile)) {
      archive.file(serverFile, { name: 'voxcpm-studio/frontend/server.ts' });
    }

    // Create empty output/model directory markers
    archive.append('', { name: 'voxcpm-studio/models/.gitkeep' });
    archive.append('', { name: 'voxcpm-studio/outputs/voices/.gitkeep' });
    archive.append('', { name: 'voxcpm-studio/outputs/generations/.gitkeep' });

    void archive.finalize();
  });

  // Error handler for Multer / JSON errors
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(400).json({ error: err.message || 'Request failed.' });
  });

  // ---------- Vite Middleware (Dev) or Static Dist (Prod) ----------
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VoxCPM Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
