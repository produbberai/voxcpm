import { AlertTriangle, Download, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface BackendOfflineBannerProps {
  backendUrl: string;
  onOpenSettings: () => void;
}

export function BackendOfflineBanner({ backendUrl, onOpenSettings }: BackendOfflineBannerProps) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-status-warn/40 bg-card px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warn" />
        <div className="space-y-0.5 text-xs leading-relaxed">
          <p className="font-medium text-foreground">
            VoxCPM 2 GPU backend not connected ({backendUrl})
          </p>
          <p className="text-muted-foreground">
            Audio upload, microphone recording, waveform inspection, and Voice Library work locally.
            Real VoxCPM 2 synthesis runs on the included Python FastAPI CUDA backend — never simulated.
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onOpenSettings}>
          <Settings2 className="h-3.5 w-3.5" />
          Configure
        </Button>
        <Button type="button" variant="outline" size="sm" asChild>
          <a href="/api/export/project" download="voxcpm-studio.zip">
            <Download className="h-3.5 w-3.5" />
            Download Backend
          </a>
        </Button>
      </div>
    </div>
  );
}
