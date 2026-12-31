import { useRef, useState } from 'react';
import { AudioWaveform, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/fields';
import { Slider } from '@/components/ui/slider';
import { WaveformPlayer } from '@/components/WaveformPlayer';
import { formatDuration, formatRelativeDate, modeLabel } from '@/lib/utils';
import type { DecodedWaveformData } from '@/lib/wavEncoder';
import type { GenerationRecord, VoiceProfile } from '@/types/studio';

interface StudioTrack {
  title: string;
  subtitle: string;
  url: string | File;
  downloadName: string;
}

interface AudioStudioProps {
  voices: VoiceProfile[];
  history: GenerationRecord[];
  activeTrack: StudioTrack | null;
  onSelectTrack: (track: StudioTrack) => void;
}

export function AudioStudio({ voices, history, activeTrack, onSelectTrack }: AudioStudioProps) {
  const localFileRef = useRef<HTMLInputElement | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [barDensity, setBarDensity] = useState(180);
  const [decoded, setDecoded] = useState<DecodedWaveformData | null>(null);

  const currentTrack: StudioTrack | null =
    activeTrack ||
    (history[0]
      ? {
          title: history[0].voiceName,
          subtitle: history[0].text,
          url: history[0].audioUrl,
          downloadName: history[0].filename,
        }
      : voices[0]
        ? {
            title: voices[0].name,
            subtitle: `${voices[0].analysis.sampleRate / 1000} kHz reference voice`,
            url: voices[0].audioUrl,
            downloadName: voices[0].filename,
          }
        : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Audio Studio
          </h1>
          <p className="text-sm text-muted-foreground">
            Inspect waveforms, verify peak and RMS loudness, audition playback speed, and download
            WAV audio.
          </p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => localFileRef.current?.click()}>
          <Upload className="h-3.5 w-3.5" />
          Open Local Audio
        </Button>
        <input
          ref={localFileRef}
          type="file"
          accept=".wav,.mp3,.flac,.ogg,.m4a,.webm,audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setDecoded(null);
              onSelectTrack({
                title: f.name,
                subtitle: 'Local audio inspection',
                url: f,
                downloadName: f.name,
              });
            }
          }}
        />
      </div>

      {/* Main Waveform Stage */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 pb-4">
          <div className="min-w-0">
            <CardTitle className="text-base truncate">
              {currentTrack ? currentTrack.title : 'No Track Selected'}
            </CardTitle>
            <CardDescription className="mt-1 truncate khmer-text">
              {currentTrack
                ? currentTrack.subtitle
                : 'Select a saved voice, generation record, or local WAV/MP3/FLAC file.'}
            </CardDescription>
          </div>
          {currentTrack && typeof currentTrack.url === 'string' && (
            <Button type="button" variant="secondary" size="sm" asChild>
              <a href={currentTrack.url} download={currentTrack.downloadName}>
                <Download className="h-3.5 w-3.5" />
                Download WAV
              </a>
            </Button>
          )}
        </CardHeader>

        <CardContent className="space-y-5">
          <WaveformPlayer
            src={currentTrack?.url ?? null}
            downloadName={currentTrack?.downloadName}
            height={148}
            barCount={barDensity}
            playbackRate={playbackRate}
            onDecoded={setDecoded}
          />

          <div className="grid grid-cols-1 gap-6 border-t border-border pt-4 lg:grid-cols-12">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:col-span-7">
              <div>
                <p className="text-xs text-muted-foreground">Duration</p>
                <p className="mt-0.5 font-mono text-sm font-medium text-foreground tabular-nums">
                  {decoded ? `${decoded.duration.toFixed(2)}s` : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Sample Rate</p>
                <p className="mt-0.5 font-mono text-sm font-medium text-foreground tabular-nums">
                  {decoded ? `${(decoded.sampleRate / 1000).toFixed(1)} kHz` : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">RMS / Peak</p>
                <p className="mt-0.5 font-mono text-sm font-medium text-foreground tabular-nums">
                  {decoded ? `${decoded.rmsDb.toFixed(1)} / ${decoded.peakDb.toFixed(1)} dB` : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">DC Offset</p>
                <p className="mt-0.5 font-mono text-sm font-medium text-foreground tabular-nums">
                  {decoded ? decoded.dcOffset.toFixed(4) : '—'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label>Audition Speed</Label>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {playbackRate.toFixed(2)}×
                  </span>
                </div>
                <Slider
                  value={[playbackRate]}
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  onValueChange={([v]) => setPlaybackRate(v)}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label>Waveform Detail</Label>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {barDensity} bars
                  </span>
                </div>
                <Slider
                  value={[barDensity]}
                  min={80}
                  max={280}
                  step={20}
                  onValueChange={([v]) => setBarDensity(v)}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Track browser */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle>Generation History</CardTitle>
            <CardDescription>Click any synthesized clip to load it on the deck.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {history.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <AudioWaveform className="h-6 w-6 text-muted-foreground/50" />
                <p className="mt-2 text-xs text-muted-foreground">No generated tracks yet.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {history.slice(0, 12).map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setDecoded(null);
                        onSelectTrack({
                          title: item.voiceName,
                          subtitle: item.text,
                          url: item.audioUrl,
                          downloadName: item.filename,
                        });
                      }}
                      className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-hover"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground khmer-text">
                          {item.text}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.voiceName} · {modeLabel(item.mode)} · {formatRelativeDate(item.createdAt)}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                        {formatDuration(item.durationSeconds)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle>Reference Voice Samples</CardTitle>
            <CardDescription>Audition saved voices from your library.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {voices.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <AudioWaveform className="h-6 w-6 text-muted-foreground/50" />
                <p className="mt-2 text-xs text-muted-foreground">No saved voice samples yet.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {voices.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setDecoded(null);
                        onSelectTrack({
                          title: v.name,
                          subtitle: `${v.analysis.sampleRate / 1000} kHz reference sample`,
                          url: v.audioUrl,
                          downloadName: v.filename,
                        });
                      }}
                      className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-hover"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{v.name}</p>
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                          {v.analysis.sampleRate / 1000} kHz · RMS {v.analysis.rmsDb.toFixed(1)} dB
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                        {formatDuration(v.analysis.durationSeconds)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
