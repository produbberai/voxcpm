import type {
  ExportFileEntry,
  GenerationRecord,
  StudioSettings,
  SystemStatus,
  VoiceProfile,
} from '@/types/studio';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function parseJson<T>(resp: Response): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    throw new ApiError(
      String(data.error || data.detail || `Request failed (HTTP ${resp.status})`),
      resp.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export const studioApi = {
  async getSystemStatus(): Promise<SystemStatus> {
    return parseJson<SystemStatus>(await fetch('/api/system/status'));
  },

  async loadModel(): Promise<void> {
    await parseJson(await fetch('/api/system/load-model', { method: 'POST' }));
  },

  async unloadModel(): Promise<void> {
    await parseJson(await fetch('/api/system/unload-model', { method: 'POST' }));
  },

  async getVoices(): Promise<VoiceProfile[]> {
    const data = await parseJson<{ voices: VoiceProfile[] }>(await fetch('/api/voices'));
    return data.voices;
  },

  async uploadVoice(formData: FormData): Promise<VoiceProfile> {
    return parseJson<VoiceProfile>(
      await fetch('/api/voice/upload', {
        method: 'POST',
        body: formData,
      })
    );
  },

  async updateVoice(
    id: string,
    patch: { name?: string; description?: string; promptTranscript?: string; language?: string }
  ): Promise<VoiceProfile> {
    return parseJson<VoiceProfile>(
      await fetch(`/api/voices/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    );
  },

  async deleteVoice(id: string): Promise<void> {
    await parseJson(await fetch(`/api/voices/${encodeURIComponent(id)}`, { method: 'DELETE' }));
  },

  async cloneVoice(payload: {
    voiceId: string;
    text: string;
    styleInstruction?: string;
    promptText?: string;
    language?: string;
    cfgValue: number;
    inferenceTimesteps: number;
    speed: number;
    seed: number | null;
    consentConfirmed: boolean;
  }): Promise<GenerationRecord> {
    return parseJson<GenerationRecord>(
      await fetch('/api/voice/clone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },

  async generateTts(payload: {
    text: string;
    voiceId?: string | null;
    voiceDesignPrompt?: string;
    styleInstruction?: string;
    language?: string;
    cfgValue: number;
    inferenceTimesteps: number;
    speed: number;
    seed: number | null;
  }): Promise<GenerationRecord> {
    return parseJson<GenerationRecord>(
      await fetch('/api/tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },

  async getHistory(): Promise<GenerationRecord[]> {
    const data = await parseJson<{ history: GenerationRecord[] }>(await fetch('/api/history'));
    return data.history;
  },

  async deleteHistory(id: string): Promise<void> {
    await parseJson(await fetch(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' }));
  },

  async getSettings(): Promise<StudioSettings> {
    const data = await parseJson<{ settings: StudioSettings }>(await fetch('/api/settings'));
    return data.settings;
  },

  async saveSettings(patch: Partial<StudioSettings>): Promise<StudioSettings> {
    const data = await parseJson<{ settings: StudioSettings }>(
      await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    );
    return data.settings;
  },

  async testBackendConnection(backendUrl: string): Promise<{
    backendUrl: string;
    reachable: boolean;
    error: string | null;
    status: Record<string, unknown> | null;
  }> {
    return parseJson(
      await fetch('/api/settings/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backendUrl }),
      })
    );
  },

  async listExportFiles(): Promise<ExportFileEntry[]> {
    const data = await parseJson<{ files: ExportFileEntry[] }>(await fetch('/api/export/files'));
    return data.files;
  },

  async readExportFile(filePath: string): Promise<{ path: string; content: string }> {
    return parseJson(
      await fetch(`/api/export/file?path=${encodeURIComponent(filePath)}`)
    );
  },
};
