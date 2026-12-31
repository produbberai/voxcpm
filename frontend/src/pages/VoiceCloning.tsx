import { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Save, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/fields';
import { Slider } from '@/components/ui/slider';
import { WaveformPlayer } from '@/components/WaveformPlayer';
import { MicRecorder } from '@/components/MicRecorder';
import { ConsentNotice } from '@/components/ConsentNotice';
import { BackendOfflineBanner } from '@/components/BackendOfflineBanner';
import { studioApi, ApiError } from '@/services/api';
import { cn, formatBytes } from '@/lib/utils';
import type { DecodedWaveformData } from '@/lib/wavEncoder';
import type { GenerationRecord, StudioSection, SystemStatus, VoiceProfile } from '@/types/studio';

interface VoiceCloningProps {
  status: SystemStatus | null;
  voices: VoiceProfile[];
  initialVoiceId?: string | null;
  onVoiceCreated: (voice: VoiceProfile) => void;
  onGenerationCreated: (rec: GenerationRecord) => void;
  onNavigate: (section: StudioSection) => void;
}

const SAMPLE_KHMER = 'សួស្តី នេះគឺជាការពិសោធន៍ក្លូនសំឡេងភាសាខ្មែរដោយប្រើ VoxCPM 2។';
const SAMPLE_ENGLISH =
  'Hello, this is a zero-shot voice cloning sample synthesized in studio 48 kHz audio with VoxCPM 2.';

export function VoiceCloning({
  status,
  voices,
  initialVoiceId,
  onVoiceCreated,
  onGenerationCreated,
  onNavigate,
}: VoiceCloningProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'upload' | 'record' | 'library'>(
    initialVoiceId ? 'library' : 'upload'
  );
  const [selectedLibraryId, setSelectedLibraryId] = useState<string>(initialVoiceId || voices[0]?.id || '');
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedSource, setStagedSource] = useState<'upload' | 'recording'>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [localAnalysis, setLocalAnalysis] = useState<DecodedWaveformData | null>(null);

  const [profileName, setProfileName] = useState('');
  const [language, setLanguage] = useState('km');
  const [promptTranscript, setPromptTranscript] = useState('');
  const [styleInstruction, setStyleInstruction] = useState('');
  const [targetText, setTargetText] = useState(SAMPLE_KHMER);
  const [cfgValue, setCfgValue] = useState(2.0);
  const [steps, setSteps] = useState(10);
  const [speed, setSpeed] = useState(1.0);
  const [seed, setSeed] = useState('');
  const [consentConfirmed, setConsentConfirmed] = useState(false);

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressNote, setProgressNote] = useState<string | null>(null);
  const [lastSavedVoice, setLastSavedVoice] = useState<VoiceProfile | null>(null);
  const [outputRecord, setOutputRecord] = useState<GenerationRecord | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);

  const activeLibraryVoice =
    voices.find((v) => v.id === selectedLibraryId) ||
    (lastSavedVoice && voices.find((v) => v.id === lastSavedVoice.id)) ||
    null;

  const acceptFile = (file: File, source: 'upload' | 'recording') => {
    setStagedFile(file);
    setStagedSource(source);
    setLastSavedVoice(null);
    setGenerationError(null);
    if (!profileName.trim()) {
      setProfileName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    }
    toast.success(`Loaded ${file.name} (${formatBytes(file.size)})`);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) acceptFile(file, 'upload');
  };

  const saveStagedProfile = async (): Promise<VoiceProfile | null> => {
    if (!stagedFile) {
      toast.error('Upload or record a reference audio clip first.');
      return null;
    }
    if (!consentConfirmed) {
      toast.error('Confirm voice ownership and permission before saving.');
      return null;
    }

    setIsSavingProfile(true);
    try {
      const form = new FormData();
      form.append('file', stagedFile);
      form.append('name', profileName.trim() || stagedFile.name.replace(/\.[^.]+$/, ''));
      form.append('language', language);
      form.append('source', stagedSource);
      form.append('prompt_transcript', promptTranscript.trim());
      form.append('consent_confirmed', 'true');

      const saved = await studioApi.uploadVoice(form);
      onVoiceCreated(saved);
      setLastSavedVoice(saved);
      setSelectedLibraryId(saved.id);
      toast.success(`Saved voice profile "${saved.name}" and completed acoustic analysis.`);
      return saved;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save voice profile.');
      return null;
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleGenerateClone = async () => {
    setGenerationError(null);
    if (!consentConfirmed) {
      setGenerationError('Please confirm voice ownership and permission attestation first.');
      return;
    }
    if (!targetText.trim()) {
      setGenerationError('Please enter target text to synthesize.');
      return;
    }

    let voiceId = inputMode === 'library' ? activeLibraryVoice?.id : lastSavedVoice?.id;
    if (!voiceId && stagedFile) {
      setProgressNote('Uploading & analyzing reference voice...');
      const saved = await saveStagedProfile();
      if (!saved) {
        setProgressNote(null);
        return;
      }
      voiceId = saved.id;
    }

    if (!voiceId) {
      setGenerationError('Upload, record, or choose a saved reference voice first.');
      return;
    }

    setIsGenerating(true);
    setProgressNote('Sending request to VoxCPM 2 inference server...');
    try {
      const rec = await studioApi.cloneVoice({
        voiceId,
        text: targetText.trim(),
        styleInstruction: styleInstruction.trim(),
        promptText: promptTranscript.trim(),
        language,
        cfgValue,
        inferenceTimesteps: steps,
        speed,
        seed: seed.trim() ? Number(seed) : null,
        consentConfirmed: true,
      });
      setOutputRecord(rec);
      onGenerationCreated(rec);
      toast.success(`Generated ${rec.durationSeconds.toFixed(1)}s cloned speech at ${rec.sampleRate / 1000} kHz.`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Voice cloning request failed.';
      setGenerationError(msg);
      toast.error('Voice cloning could not complete.');
    } finally {
      setIsGenerating(false);
      setProgressNote(null);
    }
  };

  const displayedAnalysis =
    inputMode === 'library' && activeLibraryVoice
      ? activeLibraryVoice.analysis
      : lastSavedVoice?.analysis || null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Voice Cloning
        </h1>
        <p className="text-sm text-muted-foreground">
          Upload or record a clean reference voice (5–15s) to extract speaker characteristics and
          synthesize speech with VoxCPM 2.
        </p>
      </div>

      {status && !status.backendOnline && (
        <BackendOfflineBanner
          backendUrl={status.backendUrl}
          onOpenSettings={() => onNavigate('settings')}
        />
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Reference Voice */}
        <div className="space-y-5 xl:col-span-5">
          <Card>
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Reference Audio</CardTitle>
                <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5">
                  {(
                    [
                      { id: 'upload', label: 'Upload' },
                      { id: 'record', label: 'Record' },
                      { id: 'library', label: 'Saved' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setInputMode(tab.id)}
                      className={cn(
                        'rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap',
                        inputMode === tab.id
                          ? 'bg-accent text-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              <CardDescription>Supports WAV, MP3, and FLAC up to 50 MB.</CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {inputMode === 'upload' && (
                <>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={cn(
                      'flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-6 py-8 text-center transition-colors',
                      isDragging
                        ? 'border-primary bg-primary/5'
                        : 'border-border bg-surface hover:border-primary/60'
                    )}
                  >
                    <Upload className="h-6 w-6 text-muted-foreground" />
                    <p className="mt-2.5 text-sm font-medium text-foreground">
                      Drop reference audio here, or click to browse
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      WAV, MP3, or FLAC · 5–15 seconds of clean speech recommended
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".wav,.mp3,.flac,.ogg,.m4a,.webm,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) acceptFile(file, 'upload');
                      }}
                    />
                  </div>
                  {stagedFile && (
                    <WaveformPlayer
                      src={stagedFile}
                      title={stagedFile.name}
                      subtitle={formatBytes(stagedFile.size)}
                      downloadName={stagedFile.name}
                      height={60}
                      onDecoded={setLocalAnalysis}
                    />
                  )}
                </>
              )}

              {inputMode === 'record' && (
                <>
                  <MicRecorder onRecorded={(file) => acceptFile(file, 'recording')} />
                  {stagedFile && stagedSource === 'recording' && (
                    <WaveformPlayer
                      src={stagedFile}
                      title={stagedFile.name}
                      subtitle="Recorded from microphone (PCM WAV)"
                      downloadName={stagedFile.name}
                      height={60}
                      onDecoded={setLocalAnalysis}
                    />
                  )}
                </>
              )}

              {inputMode === 'library' && (
                <div className="space-y-3">
                  {voices.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border bg-surface p-6 text-center text-xs text-muted-foreground">
                      No saved voice profiles yet. Upload or record a reference sample first.
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="saved-voice-select">Select Saved Voice</Label>
                        <select
                          id="saved-voice-select"
                          value={selectedLibraryId}
                          onChange={(e) => setSelectedLibraryId(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {voices.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} ({v.analysis.durationSeconds.toFixed(1)}s)
                            </option>
                          ))}
                        </select>
                      </div>
                      {activeLibraryVoice && (
                        <WaveformPlayer
                          src={activeLibraryVoice.audioUrl}
                          title={activeLibraryVoice.name}
                          subtitle={`${activeLibraryVoice.analysis.sampleRate} Hz · ${activeLibraryVoice.analysis.durationSeconds.toFixed(1)}s`}
                          downloadName={activeLibraryVoice.filename}
                          height={60}
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Acoustic Analysis Summary */}
              {(displayedAnalysis || localAnalysis) && (
                <div className="space-y-3 border-t border-border pt-4">
                  <p className="text-xs font-medium text-foreground">Extracted Audio Characteristics</p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
                    <div>
                      <span className="text-muted-foreground">Duration</span>
                      <p className="font-mono text-foreground tabular-nums">
                        {(displayedAnalysis?.durationSeconds ?? localAnalysis?.duration ?? 0).toFixed(2)}s
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Sample Rate</span>
                      <p className="font-mono text-foreground tabular-nums">
                        {((displayedAnalysis?.sampleRate ?? localAnalysis?.sampleRate ?? 0) / 1000).toFixed(1)} kHz
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">RMS / Peak</span>
                      <p className="font-mono text-foreground tabular-nums">
                        {(displayedAnalysis?.rmsDb ?? localAnalysis?.rmsDb ?? 0).toFixed(1)} /{' '}
                        {(displayedAnalysis?.peakDb ?? localAnalysis?.peakDb ?? 0).toFixed(1)} dB
                      </p>
                    </div>
                    {displayedAnalysis && (
                      <>
                        <div>
                          <span className="text-muted-foreground">Silence Ratio</span>
                          <p className="font-mono text-foreground tabular-nums">
                            {(displayedAnalysis.silenceRatio * 100).toFixed(0)}%
                          </p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Clipping</span>
                          <p className="font-mono text-foreground tabular-nums">
                            {(displayedAnalysis.clippingRatio * 100).toFixed(2)}%
                          </p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Est. Pitch (F0)</span>
                          <p className="font-mono text-foreground tabular-nums">
                            {displayedAnalysis.estimatedF0Hz ? `${displayedAnalysis.estimatedF0Hz} Hz` : '—'}
                          </p>
                        </div>
                      </>
                    )}
                  </div>

                  {displayedAnalysis && displayedAnalysis.advisories.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {displayedAnalysis.advisories.map((note, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-xs text-status-warn">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{note}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {displayedAnalysis && displayedAnalysis.advisories.length === 0 && (
                    <div className="flex items-center gap-2 text-xs text-status-ok">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Reference audio passed duration, loudness, and clipping checks.</span>
                    </div>
                  )}
                </div>
              )}

              {inputMode !== 'library' && (
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="voice-profile-name">Voice Profile Name</Label>
                    <Input
                      id="voice-profile-name"
                      placeholder="e.g., Narrator Studio Mic"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prompt-transcript">
                      Reference Transcript (optional — enables Hi-Fi Ultimate Cloning)
                    </Label>
                    <Textarea
                      id="prompt-transcript"
                      rows={2}
                      className="min-h-[68px] khmer-text"
                      placeholder="Exact words spoken in the reference audio clip..."
                      value={promptTranscript}
                      onChange={(e) => setPromptTranscript(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <ConsentNotice
                checked={consentConfirmed}
                onChange={setConsentConfirmed}
                id="clone-consent"
              />

              {inputMode !== 'library' && (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  disabled={!stagedFile || !consentConfirmed || isSavingProfile}
                  onClick={() => void saveStagedProfile()}
                >
                  {isSavingProfile ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Analyze &amp; Save to Voice Library
                </Button>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Target Synthesis */}
        <div className="space-y-5 xl:col-span-7">
          <Card>
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Synthesis Script</CardTitle>
                  <CardDescription className="mt-1">
                    Enter text in Khmer, English, or any of the 30 languages supported by VoxCPM 2.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setLanguage('km');
                      setTargetText(SAMPLE_KHMER);
                    }}
                  >
                    Khmer sample
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setLanguage('en');
                      setTargetText(SAMPLE_ENGLISH);
                    }}
                  >
                    English sample
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="clone-target-text">Target Text</Label>
                <Textarea
                  id="clone-target-text"
                  value={targetText}
                  onChange={(e) => setTargetText(e.target.value)}
                  className="min-h-[150px] text-base khmer-text"
                  placeholder="Type or paste the speech you want VoxCPM 2 to generate..."
                />
                <p className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                  {targetText.length} characters
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="clone-language">Language</Label>
                  <select
                    id="clone-language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="auto">Auto-detect (Recommended)</option>
                    <option value="km">Khmer (ភាសាខ្មែរ)</option>
                    <option value="en">English</option>
                    <option value="zh">Chinese</option>
                    <option value="ja">Japanese</option>
                    <option value="ko">Korean</option>
                    <option value="vi">Vietnamese</option>
                    <option value="th">Thai</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="clone-style">Style Control (optional)</Label>
                  <Input
                    id="clone-style"
                    placeholder="e.g., calm, warm tone, slightly faster"
                    value={styleInstruction}
                    onChange={(e) => setStyleInstruction(e.target.value)}
                  />
                </div>
              </div>

              {/* Parameters */}
              <div className="grid grid-cols-1 gap-5 border-t border-border pt-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <Label>CFG Guidance</Label>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {cfgValue.toFixed(1)}
                    </span>
                  </div>
                  <Slider
                    value={[cfgValue]}
                    min={0.5}
                    max={4.0}
                    step={0.1}
                    onValueChange={([v]) => setCfgValue(v)}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <Label>Diffusion Steps</Label>
                    <span className="font-mono text-muted-foreground tabular-nums">{steps}</span>
                  </div>
                  <Slider
                    value={[steps]}
                    min={4}
                    max={32}
                    step={1}
                    onValueChange={([v]) => setSteps(v)}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <Label>Speech Speed</Label>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {speed.toFixed(2)}×
                    </span>
                  </div>
                  <Slider
                    value={[speed]}
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    onValueChange={([v]) => setSpeed(v)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="clone-seed">Seed (optional)</Label>
                  <Input
                    id="clone-seed"
                    type="number"
                    placeholder="Random"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>

              {generationError && (
                <div className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-foreground">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <p className="leading-relaxed">{generationError}</p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-muted-foreground">
                  {progressNote ||
                    (promptTranscript.trim()
                      ? 'Mode: Hi-Fi Ultimate Clone (continuation)'
                      : 'Mode: Zero-Shot Controllable Clone')}
                </span>
                <Button
                  type="button"
                  size="lg"
                  disabled={isGenerating || isSavingProfile || !consentConfirmed}
                  onClick={() => void handleGenerateClone()}
                >
                  {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {isGenerating ? 'Synthesizing...' : 'Generate Cloned Speech'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Output Audio</CardTitle>
              <CardDescription>
                Real 48 kHz WAV generated directly by the connected VoxCPM 2 backend.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {outputRecord ? (
                <div className="space-y-3">
                  <WaveformPlayer
                    src={outputRecord.audioUrl}
                    title={outputRecord.voiceName}
                    subtitle={outputRecord.text}
                    downloadName={outputRecord.filename}
                    height={84}
                  />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
                    <span>{outputRecord.durationSeconds.toFixed(2)}s</span>
                    <span aria-hidden="true">·</span>
                    <span>{(outputRecord.sampleRate / 1000).toFixed(1)} kHz</span>
                    <span aria-hidden="true">·</span>
                    <span>Inference {outputRecord.inferenceTimeSeconds.toFixed(2)}s</span>
                    <span aria-hidden="true">·</span>
                    <span>RTF {outputRecord.rtf.toFixed(2)}×</span>
                  </div>
                </div>
              ) : (
                <WaveformPlayer src={null} height={84} />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
