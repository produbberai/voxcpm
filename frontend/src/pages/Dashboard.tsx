import { ArrowRight, AudioWaveform, Download, Mic2, MessageSquareText, Play, Server } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BackendOfflineBanner } from '@/components/BackendOfflineBanner';
import { formatDuration, formatRelativeDate, modeLabel } from '@/lib/utils';
import type { GenerationRecord, StudioSection, SystemStatus, VoiceProfile } from '@/types/studio';

interface DashboardProps {
  status: SystemStatus | null;
  voices: VoiceProfile[];
  history: GenerationRecord[];
  onNavigate: (section: StudioSection) => void;
  onInspectAudio: (item: { title: string; subtitle: string; url: string; downloadName: string }) => void;
}

export function Dashboard({
  status,
  voices,
  history,
  onNavigate,
  onInspectAudio,
}: DashboardProps) {
  const totalSeconds = history.reduce((acc, item) => acc + item.durationSeconds, 0);
  const recent = history.slice(0, 6);
  const isOnline = Boolean(status?.backendOnline);
  const gpuUsageText =
    status?.gpu.cudaAvailable && status.gpu.utilizationPercent !== null
      ? `${status.gpu.utilizationPercent.toFixed(0)}%`
      : status?.gpu.cudaAvailable
        ? 'Idle'
        : 'Unavailable';
  const vramText =
    status?.gpu.vramUsedMb !== null && status?.gpu.vramTotalMb !== null && status?.gpu.vramTotalMb
      ? `${(status.gpu.vramUsedMb / 1024).toFixed(1)} / ${(status.gpu.vramTotalMb / 1024).toFixed(1)} GB VRAM`
      : status?.host
        ? `Host RAM: ${status.host.ramUsedGb} / ${status.host.ramTotalGb} GB`
        : 'No GPU connected';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Studio Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Multilingual voice cloning and 48 kHz speech synthesis powered by OpenBMB VoxCPM 2.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate('tts')}>
            <MessageSquareText className="h-3.5 w-3.5" />
            Text to Speech
          </Button>
          <Button type="button" size="sm" onClick={() => onNavigate('cloning')}>
            <Mic2 className="h-3.5 w-3.5" />
            Clone Voice
          </Button>
        </div>
      </div>

      {status && !status.backendOnline && (
        <BackendOfflineBanner
          backendUrl={status.backendUrl}
          onOpenSettings={() => onNavigate('settings')}
        />
      )}

      {/* Primary KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Generated Audio</CardDescription>
            <CardTitle className="font-mono text-2xl font-semibold tabular-nums">
              {history.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {formatDuration(totalSeconds)} total synthesized duration
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Saved Voice Profiles</CardDescription>
            <CardTitle className="font-mono text-2xl font-semibold tabular-nums">
              {voices.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Consent-verified reference samples
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Model Status</CardDescription>
            <CardTitle className="text-xl font-semibold text-foreground">
              {!isOnline
                ? 'Backend Offline'
                : status?.model.loaded
                  ? 'Loaded'
                  : 'Ready to Load'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground truncate">
            {status?.model.id || 'openbmb/VoxCPM2'} · {status?.model.sampleRate ? `${status.model.sampleRate / 1000} kHz` : '48 kHz'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>GPU Usage</CardDescription>
            <CardTitle className="font-mono text-2xl font-semibold tabular-nums">
              {gpuUsageText}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground truncate tabular-nums">
            {status?.gpu.deviceName ? `${status.gpu.deviceName} · ${vramText}` : vramText}
          </CardContent>
        </Card>
      </div>

      {/* Main split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
            <div>
              <CardTitle>Recent Generations</CardTitle>
              <CardDescription className="mt-1">
                Completed real synthesis runs from your connected VoxCPM 2 backend.
              </CardDescription>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => onNavigate('history')}>
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {recent.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <AudioWaveform className="h-8 w-8 text-muted-foreground/50" />
                <p className="mt-3 text-sm font-medium text-foreground">No generated audio yet</p>
                <p className="mt-1 max-w-md text-xs text-muted-foreground leading-relaxed">
                  Connect your Python FastAPI VoxCPM 2 CUDA backend in Settings, upload or record a
                  reference voice, and run your first synthesis.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <Button type="button" size="sm" onClick={() => onNavigate('cloning')}>
                    Prepare Reference Voice
                  </Button>
                  <Button type="button" variant="secondary" size="sm" asChild>
                    <a href="/api/export/project" download="voxcpm-studio.zip">
                      <Download className="h-3.5 w-3.5" />
                      Download Project ZIP
                    </a>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="px-5 py-2.5 font-medium">Text</th>
                      <th className="px-3 py-2.5 font-medium">Voice</th>
                      <th className="px-3 py-2.5 font-medium">Mode</th>
                      <th className="px-3 py-2.5 text-right font-medium">Duration</th>
                      <th className="px-5 py-2.5 text-right font-medium">Created</th>
                      <th className="px-4 py-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {recent.map((item) => (
                      <tr key={item.id} className="transition-colors hover:bg-surface-hover">
                        <td className="max-w-[240px] truncate px-5 py-3 text-foreground khmer-text">
                          {item.text}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                          {item.voiceName}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                          {modeLabel(item.mode)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-foreground tabular-nums">
                          {formatDuration(item.durationSeconds)}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-right text-muted-foreground tabular-nums">
                          {formatRelativeDate(item.createdAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Inspect in Audio Studio"
                            onClick={() =>
                              onInspectAudio({
                                title: item.voiceName,
                                subtitle: item.text,
                                url: item.audioUrl,
                                downloadName: item.filename,
                              })
                            }
                          >
                            <Play className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>Runtime Diagnostics</CardTitle>
            <CardDescription className="mt-1">
              Live hardware and backend dependency status.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 text-xs">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">VoxCPM API</span>
                <span className="font-mono text-foreground tabular-nums">
                  {isOnline ? 'Connected' : 'Disconnected'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">FFmpeg Processor</span>
                <span className="font-mono text-foreground">
                  {status?.ffmpegAvailable ? 'Available' : 'Not detected'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">CUDA Acceleration</span>
                <span className="font-mono text-foreground">
                  {status?.gpu.cudaAvailable ? 'Enabled' : 'No GPU'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Host Memory</span>
                <span className="font-mono text-foreground tabular-nums">
                  {status ? `${status.host.ramUsedGb} / ${status.host.ramTotalGb} GB` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">CPU Threads</span>
                <span className="font-mono text-foreground tabular-nums">
                  {status?.host.cpuCores ?? '—'}
                </span>
              </div>
            </div>

            <div className="border-t border-border pt-4">
              <p className="font-medium text-foreground">Run VoxCPM 2 Locally</p>
              <p className="mt-1 text-muted-foreground leading-relaxed">
                Download the complete studio archive with the Python FastAPI backend, CUDA 12.x
                Windows/Linux scripts, and official <span className="font-mono">openbmb/VoxCPM2</span>{' '}
                pipeline.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <Button type="button" variant="secondary" size="sm" asChild className="w-full">
                  <a href="/api/export/project" download="voxcpm-studio.zip">
                    <Download className="h-3.5 w-3.5" />
                    Download Complete Project (.zip)
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => onNavigate('settings')}
                >
                  <Server className="h-3.5 w-3.5" />
                  Open Connection &amp; Setup Guide
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
