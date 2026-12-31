import { useEffect, useRef, useState } from 'react';
import { Mic, RotateCcw, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { decodeBlobToWavFile } from '@/lib/wavEncoder';
import { formatDurationPrecise } from '@/lib/utils';

interface MicRecorderProps {
  onRecorded: (file: File) => void;
}

export function MicRecorder({ onRecorded }: MicRecorderProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const startTimeRef = useRef<number>(0);

  const cleanup = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
    }
    audioCtxRef.current = null;
  };

  useEffect(() => cleanup, []);

  const startRecording = async () => {
    setError(null);
    setStatusNote(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      // Live Web Audio analyzer for real input waveform
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const draw = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const dpr = window.devicePixelRatio || 1;
        const width = Math.max(120, canvas.getBoundingClientRect().width);
        const height = 56;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        analyser.getByteTimeDomainData(data);
        ctx.strokeStyle = '#e5953a';
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        const sliceWidth = width / data.length;
        for (let i = 0; i < data.length; i++) {
          const v = data[i] / 128.0;
          const y = (v * height) / 2;
          if (i === 0) ctx.moveTo(0, y);
          else ctx.lineTo(i * sliceWidth, y);
        }
        ctx.stroke();
        rafRef.current = requestAnimationFrame(draw);
      };
      draw();

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        cleanup();
        setIsRecording(false);
        try {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const wavFile = await decodeBlobToWavFile(blob, `mic-recording-${stamp}.wav`);
          setStatusNote(`Captured ${(wavFile.size / 1024).toFixed(0)} KB PCM WAV.`);
          onRecorded(wavFile);
        } catch {
          const fallbackFile = new File([blob], 'mic-recording.webm', { type: blob.type || 'audio/webm' });
          onRecorded(fallbackFile);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(100);
      startTimeRef.current = Date.now();
      setElapsed(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setElapsed((Date.now() - startTimeRef.current) / 1000);
      }, 100);
    } catch (err) {
      cleanup();
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone access was denied. Allow microphone permissions and try again.'
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-foreground">Direct Microphone Capture</p>
          <p className="text-xs text-muted-foreground">
            Speak clearly for 5–15 seconds in a quiet room. Recordings encode directly to WAV.
          </p>
        </div>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {formatDurationPrecise(elapsed)}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        className="h-14 w-full rounded border border-border bg-background/60"
      />

      <div className="flex flex-wrap items-center gap-2">
        {!isRecording ? (
          <Button type="button" onClick={startRecording} size="sm">
            <Mic className="h-3.5 w-3.5" />
            Start Recording
          </Button>
        ) : (
          <Button type="button" variant="destructive" onClick={stopRecording} size="sm">
            <Square className="h-3.5 w-3.5" />
            Stop &amp; Convert to WAV
          </Button>
        )}
        {!isRecording && elapsed > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setElapsed(0);
              setStatusNote(null);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Timer
          </Button>
        )}
        {statusNote && <span className="text-xs text-muted-foreground">{statusNote}</span>}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
