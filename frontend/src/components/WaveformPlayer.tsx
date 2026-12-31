import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn, formatDurationPrecise } from '@/lib/utils';
import { decodeAudioForWaveform, type DecodedWaveformData } from '@/lib/wavEncoder';

interface WaveformPlayerProps {
  src: string | File | Blob | null;
  title?: string;
  subtitle?: string;
  downloadName?: string;
  height?: number;
  barCount?: number;
  playbackRate?: number;
  compact?: boolean;
  onDecoded?: (data: DecodedWaveformData) => void;
  className?: string;
}

export function WaveformPlayer({
  src,
  title,
  subtitle,
  downloadName = 'voxcpm-audio.wav',
  height = 72,
  barCount = 128,
  playbackRate = 1.0,
  compact = false,
  onDecoded,
  className,
}: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [waveform, setWaveform] = useState<DecodedWaveformData | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Create object URL for File/Blob sources
  useEffect(() => {
    if (!src) {
      setObjectUrl(null);
      setWaveform(null);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }
    if (typeof src === 'string') {
      setObjectUrl(src);
      return;
    }
    const url = URL.createObjectURL(src);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [src]);

  // Decode actual PCM peaks for high-DPI canvas waveform
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    setIsLoading(true);
    setDecodeError(null);
    decodeAudioForWaveform(src, barCount)
      .then((data) => {
        if (cancelled) return;
        setWaveform(data);
        setDuration(data.duration);
        onDecoded?.(data);
      })
      .catch(() => {
        if (cancelled) return;
        setDecodeError('Preview waveform unavailable for this format; playback remains active.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [src, barCount]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Render waveform canvas with playhead progress
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(120, Math.floor(rect.width));
    const h = height;
    canvas.width = width * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, width, h);

    // Center baseline
    const midY = h / 2;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(0, midY - 0.5, width, 1);

    if (!waveform) {
      ctx.fillStyle = 'rgba(138, 148, 166, 0.25)';
      const step = width / 64;
      for (let i = 0; i < 64; i++) {
        const barH = 4;
        ctx.fillRect(i * step + 1, midY - barH / 2, Math.max(2, step - 2), barH);
      }
      return;
    }

    const peaks = waveform.peaks;
    const count = peaks.length;
    const slotW = width / count;
    const barW = Math.max(1.5, slotW * 0.64);
    const maxPeak = Math.max(0.05, ...Array.from(peaks));
    const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
    const progressX = progress * width;

    for (let i = 0; i < count; i++) {
      const norm = peaks[i] / maxPeak;
      const barH = Math.max(3, norm * (h - 10));
      const x = i * slotW + (slotW - barW) / 2;
      const y = midY - barH / 2;
      ctx.fillStyle = x <= progressX ? '#e5953a' : '#323a4d';
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, 1.5);
      ctx.fill();
    }

    // Playhead line
    if (progress > 0 && progress < 1) {
      ctx.fillStyle = '#f6c280';
      ctx.fillRect(progressX - 1, 2, 2, h - 4);
    }
  }, [waveform, currentTime, duration, height]);

  const handleTogglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !objectUrl) return;
    if (audio.paused) {
      audio.playbackRate = playbackRate;
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const handleStop = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    setCurrentTime(0);
    setIsPlaying(false);
  };

  const handleSeek = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const audio = audioRef.current;
    const canvas = canvasRef.current;
    if (!audio || !canvas || !duration) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const next = ratio * duration;
    audio.currentTime = next;
    setCurrentTime(next);
  };

  if (!src) {
    return (
      <div
        className={cn(
          'flex items-center justify-center rounded-lg border border-dashed border-border bg-surface px-4 text-xs text-muted-foreground',
          compact ? 'h-20' : 'h-28',
          className
        )}
      >
        No audio loaded yet.
      </div>
    );
  }

  return (
    <div className={cn('rounded-lg border border-border bg-surface p-3.5', className)}>
      {objectUrl && (
        <audio
          ref={audioRef}
          src={objectUrl}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) {
              setDuration(e.currentTarget.duration);
            }
          }}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          onPause={() => setIsPlaying(false)}
          onPlay={() => setIsPlaying(true)}
        />
      )}

      {(title || subtitle) && (
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <div className="min-w-0">
            {title && <p className="truncate text-sm font-medium text-foreground">{title}</p>}
            {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          {waveform && (
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
              {(waveform.sampleRate / 1000).toFixed(1)} kHz · {waveform.channels === 1 ? 'Mono' : 'Stereo'}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center gap-3">
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="default"
            size="icon-sm"
            onClick={handleTogglePlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            onClick={handleStop}
            aria-label="Stop audio"
          >
            <Square className="h-3 w-3" />
          </Button>
        </div>

        <div className="min-w-0 flex-1">
          <canvas
            ref={canvasRef}
            onClick={handleSeek}
            style={{ height: `${height}px` }}
            className={cn(
              'w-full cursor-pointer rounded',
              isLoading && 'opacity-60'
            )}
            aria-label="Audio waveform scrubber"
          />
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDurationPrecise(currentTime)} / {formatDurationPrecise(duration)}
          </span>
          {objectUrl && (
            <Button type="button" variant="ghost" size="icon-sm" asChild>
              <a href={objectUrl} download={downloadName} aria-label="Download WAV">
                <Download className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
        </div>
      </div>

      {decodeError && <p className="mt-2 text-[11px] text-muted-foreground">{decodeError}</p>}
    </div>
  );
}
