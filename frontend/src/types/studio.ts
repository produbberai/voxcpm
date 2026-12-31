export type StudioSection =
  | 'dashboard'
  | 'cloning'
  | 'tts'
  | 'library'
  | 'studio'
  | 'history'
  | 'settings';

export interface AudioAnalysis {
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

export interface VoiceProfile {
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

export interface GenerationRecord {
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

export interface SystemStatus {
  backendOnline: boolean;
  backendUrl: string;
  backendError: string | null;
  ffmpegAvailable: boolean;
  counts: {
    voices: number;
    generations: number;
    totalGeneratedSeconds: number;
  };
  model: {
    id: string;
    loaded: boolean;
    activeDevice: string;
    sampleRate: number;
    loadTimeSeconds: number | null;
    lastError: string | null;
  };
  gpu: {
    cudaAvailable: boolean;
    deviceCount: number;
    deviceName: string | null;
    utilizationPercent: number | null;
    vramUsedMb: number | null;
    vramTotalMb: number | null;
    vramPercent: number | null;
    driverVersion: string | null;
  };
  host: {
    cpuPercent: number | null;
    cpuCores: number;
    ramUsedGb: number;
    ramTotalGb: number;
    ramPercent: number;
    platform: string;
  };
}

export interface StudioSettings {
  backendUrl: string;
  defaultModelId: string;
  defaultCfgValue: number;
  defaultTimesteps: number;
  defaultLanguage: string;
  enableOptimizeWindows: boolean;
}

export interface ExportFileEntry {
  path: string;
  sizeBytes: number;
}
