import { useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/fields';
import { Slider } from '@/components/ui/slider';
import { WaveformPlayer } from '@/components/WaveformPlayer';
import { BackendOfflineBanner } from '@/components/BackendOfflineBanner';
import { ApiError, studioApi } from '@/services/api';
import type { GenerationRecord, StudioSection, SystemStatus, VoiceProfile } from '@/types/studio';

interface TextToSpeechProps {
  status: SystemStatus | null;
  voices: VoiceProfile[];
  initialVoiceId?: string | null;
  onGenerationCreated: (rec: GenerationRecord) => void;
  onNavigate: (section: StudioSection) => void;
}

const PRESETS = [
  {
    label: 'Khmer Greeting',
    lang: 'km',
    text: 'សូមស្វាគមន៍មកកាន់ VoxCPM Studio។ នេះគឺជាប្រព័ន្ធបង្កើតសំឡេងឆ្លាតវៃដែលគាំទ្រភាសាខ្មែរ និងភាសាអង់គ្លេស។',
    style: '',
  },
  {
    label: 'English Narration',
    lang: 'en',
    text: 'VoxCPM 2 synthesizes expressive multilingual speech natively at 48 kHz using diffusion autoregressive generation.',
    style: 'warm, articulate studio narrator in a calm voice',
  },
  {
    label: 'Mixed KM + EN',
    lang: 'auto',
    text: 'ថ្ងៃនេះយើងនឹងសាកល្បង VoxCPM 2 សម្រាប់បង្កើតសំឡេងភាសាខ្មែរ ជាមួយនឹងគុណភាព 48 kHz។',
    style: '',
  },
];

export function TextToSpeech({
  status,
  voices,
  initialVoiceId,
  onGenerationCreated,
  onNavigate,
}: TextToSpeechProps) {
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(initialVoiceId || '');
  const [voiceDesignPrompt, setVoiceDesignPrompt] = useState('');
  const [styleInstruction, setStyleInstruction] = useState('');
  const [language, setLanguage] = useState('auto');
  const [text, setText] = useState(PRESETS[0].text);
  const [cfgValue, setCfgValue] = useState(2.0);
  const [steps, setSteps] = useState(10);
  const [speed, setSpeed] = useState(1.0);
  const [seed, setSeed] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<GenerationRecord | null>(null);

  const handleGenerate = async () => {
    setError(null);
    if (!text.trim()) {
      setError('Please enter text to synthesize.');
      return;
    }

    setIsGenerating(true);
    try {
      const rec = await studioApi.generateTts({
        text: text.trim(),
        voiceId: selectedVoiceId || null,
        voiceDesignPrompt: selectedVoiceId ? '' : voiceDesignPrompt.trim(),
        styleInstruction: styleInstruction.trim(),
        language,
        cfgValue,
        inferenceTimesteps: steps,
        speed,
        seed: seed.trim() ? Number(seed) : null,
      });
      setOutput(rec);
      onGenerationCreated(rec);
      toast.success(`Synthesized ${rec.durationSeconds.toFixed(1)}s audio.`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Speech generation failed.';
      setError(msg);
      toast.error('Text-to-Speech could not complete.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Text to Speech
        </h1>
        <p className="text-sm text-muted-foreground">
          Generate natural Khmer and English speech with a saved voice profile or natural-language
          Voice Design.
        </p>
      </div>

      {status && !status.backendOnline && (
        <BackendOfflineBanner
          backendUrl={status.backendUrl}
          onOpenSettings={() => onNavigate('settings')}
        />
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Speech Editor</CardTitle>
                <div className="flex flex-wrap items-center gap-1.5">
                  {PRESETS.map((preset) => (
                    <Button
                      key={preset.label}
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setText(preset.text);
                        setLanguage(preset.lang);
                        if (preset.style && !selectedVoiceId) {
                          setVoiceDesignPrompt(preset.style);
                        }
                      }}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>
              <CardDescription>
                No manual language tags required; VoxCPM 2 detects Khmer, English, and 28 other
                languages automatically.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="min-h-[240px] text-base leading-relaxed khmer-text"
                placeholder="Write or paste your script in Khmer or English..."
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {text.trim() ? text.trim().split(/\s+/).length : 0} words · {text.length} chars
                </span>
                <Button
                  type="button"
                  size="lg"
                  disabled={isGenerating}
                  onClick={() => void handleGenerate()}
                >
                  {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {isGenerating ? 'Generating Speech...' : 'Generate Speech'}
                </Button>
              </div>
              {error && (
                <div className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-foreground">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <p className="leading-relaxed">{error}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Preview &amp; Download</CardTitle>
              <CardDescription>48 kHz PCM 16-bit WAV output preview.</CardDescription>
            </CardHeader>
            <CardContent>
              {output ? (
                <div className="space-y-3">
                  <WaveformPlayer
                    src={output.audioUrl}
                    title={output.voiceName}
                    subtitle={output.text}
                    downloadName={output.filename}
                    height={84}
                  />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
                    <span>{output.durationSeconds.toFixed(2)}s</span>
                    <span aria-hidden="true">·</span>
                    <span>{(output.sampleRate / 1000).toFixed(1)} kHz</span>
                    <span aria-hidden="true">·</span>
                    <span>Inference {output.inferenceTimeSeconds.toFixed(2)}s</span>
                  </div>
                </div>
              ) : (
                <WaveformPlayer src={null} height={84} />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5 xl:col-span-4">
          <Card>
            <CardHeader className="pb-4">
              <CardTitle>Voice &amp; Parameters</CardTitle>
              <CardDescription>Select a saved speaker or describe a new voice.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="tts-voice">Voice Source</Label>
                <select
                  id="tts-voice"
                  value={selectedVoiceId}
                  onChange={(e) => setSelectedVoiceId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Zero-Shot Voice Design (no reference)</option>
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.analysis.durationSeconds.toFixed(1)}s)
                    </option>
                  ))}
                </select>
              </div>

              {!selectedVoiceId && (
                <div className="space-y-1.5">
                  <Label htmlFor="voice-design-prompt">Voice Design Description</Label>
                  <Textarea
                    id="voice-design-prompt"
                    className="min-h-[80px]"
                    placeholder="e.g., A warm, gentle female voice in her 30s speaking calmly"
                    value={voiceDesignPrompt}
                    onChange={(e) => setVoiceDesignPrompt(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="tts-style">Emotion / Pace Instruction (optional)</Label>
                <Input
                  id="tts-style"
                  placeholder="e.g., steady newsreader cadence"
                  value={styleInstruction}
                  onChange={(e) => setStyleInstruction(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tts-language">Language</Label>
                <select
                  id="tts-language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="km">Khmer (ភាសាខ្មែរ)</option>
                  <option value="en">English</option>
                  <option value="zh">Chinese</option>
                  <option value="ja">Japanese</option>
                  <option value="ko">Korean</option>
                  <option value="vi">Vietnamese</option>
                  <option value="th">Thai</option>
                </select>
              </div>

              <div className="space-y-4 border-t border-border pt-4">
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

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <Label>CFG Value</Label>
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
                    <Label>Inference Steps</Label>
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

                <div className="space-y-1.5">
                  <Label htmlFor="tts-seed">Seed (optional)</Label>
                  <Input
                    id="tts-seed"
                    type="number"
                    placeholder="Random"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
