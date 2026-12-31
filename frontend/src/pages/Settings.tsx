import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  Loader2,
  Power,
  RefreshCw,
  Save,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/fields';
import { Switch } from '@/components/ui/switch';
import { studioApi } from '@/services/api';
import { formatBytes } from '@/lib/utils';
import type { ExportFileEntry, StudioSettings, SystemStatus } from '@/types/studio';

interface SettingsProps {
  status: SystemStatus | null;
  onRefreshStatus: () => Promise<void>;
}

const WINDOWS_INSTALL_CMDS = `winget install Gyan.FFmpeg
git clone <your-repo-or-extract-zip>
cd voxcpm-studio
.\\install_windows.bat
python -c "from huggingface_hub import snapshot_download; snapshot_download('openbmb/VoxCPM2', local_dir='./models/VoxCPM2')"
.\\run_windows.bat`;

export function Settings({ status, onRefreshStatus }: SettingsProps) {
  const [settings, setSettings] = useState<StudioSettings | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    reachable: boolean;
    message: string;
  } | null>(null);
  const [modelBusy, setModelBusy] = useState(false);

  const [files, setFiles] = useState<ExportFileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [fileContent, setFileContent] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);

  useEffect(() => {
    void studioApi.getSettings().then(setSettings).catch(() => {});
    void studioApi
      .listExportFiles()
      .then((list) => {
        setFiles(list);
        const preferred = list.find((f) => f.path === 'backend/models/voxcpm_engine.py') || list[0];
        if (preferred) {
          setSelectedFile(preferred.path);
          void loadFile(preferred.path);
        }
      })
      .catch(() => {});
  }, []);

  const loadFile = async (filePath: string) => {
    setSelectedFile(filePath);
    setLoadingFile(true);
    try {
      const data = await studioApi.readExportFile(filePath);
      setFileContent(data.content);
    } catch {
      setFileContent('Unable to read file.');
    } finally {
      setLoadingFile(false);
    }
  };

  const handleSave = async () => {
    if (!settings) return;
    setIsSaving(true);
    try {
      const updated = await studioApi.saveSettings(settings);
      setSettings(updated);
      toast.success('Settings saved.');
      await onRefreshStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    if (!settings) return;
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await studioApi.testBackendConnection(settings.backendUrl);
      setTestResult({
        reachable: res.reachable,
        message: res.reachable
          ? `Connected to FastAPI VoxCPM 2 backend at ${res.backendUrl}.`
          : res.error || 'Backend could not be reached.',
      });
      await onRefreshStatus();
    } catch (err) {
      setTestResult({
        reachable: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleModelToggle = async (load: boolean) => {
    setModelBusy(true);
    try {
      if (load) {
        await studioApi.loadModel();
        toast.success('VoxCPM 2 loaded into memory.');
      } else {
        await studioApi.unloadModel();
        toast.success('VoxCPM 2 unloaded and VRAM released.');
      }
      await onRefreshStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Model action failed.');
    } finally {
      setModelBusy(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Settings &amp; Deployment
          </h1>
          <p className="text-sm text-muted-foreground">
            Connect your live Python FastAPI VoxCPM 2 CUDA backend or download the complete project
            source code.
          </p>
        </div>
        <Button type="button" size="sm" asChild>
          <a href="/api/export/project" download="voxcpm-studio.zip">
            <Download className="h-3.5 w-3.5" />
            Download Complete Project (.zip)
          </a>
        </Button>
      </div>

      {/* Backend Connection */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader className="pb-4">
            <CardTitle>VoxCPM 2 FastAPI Backend</CardTitle>
            <CardDescription>
              All voice cloning and TTS requests proxy directly to this URL for real{' '}
              <span className="font-mono">openbmb/VoxCPM2</span> inference.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="backend-url">Backend Base URL</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="backend-url"
                  value={settings?.backendUrl || ''}
                  onChange={(e) =>
                    setSettings((prev) => (prev ? { ...prev, backendUrl: e.target.value } : prev))
                  }
                  placeholder="http://127.0.0.1:8000"
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isTesting || !settings}
                  onClick={() => void handleTest()}
                >
                  {isTesting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Test Connection
                </Button>
              </div>
            </div>

            {testResult && (
              <div
                className={`flex items-start gap-2 rounded-md border p-3 text-xs ${
                  testResult.reachable
                    ? 'border-status-ok/40 bg-status-ok/10 text-foreground'
                    : 'border-status-warn/40 bg-status-warn/10 text-foreground'
                }`}
              >
                {testResult.reachable ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-status-ok" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-warn" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="default-model-id">Model ID / Local Path</Label>
                <Input
                  id="default-model-id"
                  value={settings?.defaultModelId || 'openbmb/VoxCPM2'}
                  onChange={(e) =>
                    setSettings((prev) =>
                      prev ? { ...prev, defaultModelId: e.target.value } : prev
                    )
                  }
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="default-lang">Default Language</Label>
                <select
                  id="default-lang"
                  value={settings?.defaultLanguage || 'auto'}
                  onChange={(e) =>
                    setSettings((prev) =>
                      prev ? { ...prev, defaultLanguage: e.target.value } : prev
                    )
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="km">Khmer</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
              <div>
                <p className="text-xs font-medium text-foreground">
                  Windows Triton Safeguard (optimize=False)
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Recommended on Windows 10/11 to prevent torch.compile/Triton startup errors.
                </p>
              </div>
              <Switch
                checked={Boolean(settings?.enableOptimizeWindows)}
                onCheckedChange={(checked) =>
                  setSettings((prev) =>
                    prev ? { ...prev, enableOptimizeWindows: checked } : prev
                  )
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!status?.backendOnline || modelBusy || status?.model.loaded}
                  onClick={() => void handleModelToggle(true)}
                >
                  <Power className="h-3.5 w-3.5" />
                  Load Model
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!status?.backendOnline || modelBusy || !status?.model.loaded}
                  onClick={() => void handleModelToggle(false)}
                >
                  Unload VRAM
                </Button>
              </div>
              <Button type="button" size="sm" disabled={isSaving} onClick={() => void handleSave()}>
                <Save className="h-3.5 w-3.5" />
                Save Settings
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="xl:col-span-5">
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-3">
            <div>
              <CardTitle>Windows 10/11 &amp; CUDA Quickstart</CardTitle>
              <CardDescription className="mt-1">
                Python 3.10–3.12 · CUDA 12.x · 8 GB+ VRAM recommended.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Copy commands"
              onClick={() => void copyText(WINDOWS_INSTALL_CMDS, 'Commands')}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <pre className="overflow-x-auto rounded-md border border-border bg-background p-3.5 font-mono text-[11px] leading-relaxed text-foreground/90">
              {WINDOWS_INSTALL_CMDS}
            </pre>
            <p className="text-xs text-muted-foreground leading-relaxed">
              The downloadable ZIP archive includes the complete FastAPI backend, SQLAlchemy
              SQLite/PostgreSQL schema, official <span className="font-mono">VoxCPM.from_pretrained</span>{' '}
              inference engine, FFmpeg/librosa processor, Linux shell installers, and full README.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Interactive Backend Source Code Browser */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle>Included Backend Source Files</CardTitle>
          <CardDescription>
            Inspect every real Python FastAPI, VoxCPM 2 inference, database, and setup file bundled
            in the project archive.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <div className="max-h-[460px] overflow-y-auto border-b border-border p-2 lg:col-span-4 lg:border-b-0 lg:border-r">
              {files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => void loadFile(f.path)}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left font-mono text-[11px] transition-colors ${
                    selectedFile === f.path
                      ? 'bg-accent text-foreground'
                      : 'text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f.path}</span>
                  </span>
                  <span className="shrink-0 tabular-nums opacity-70">{formatBytes(f.sizeBytes)}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-col lg:col-span-8">
              <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <span className="truncate font-mono text-xs text-foreground">{selectedFile}</span>
                {fileContent && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyText(fileContent, selectedFile)}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </Button>
                )}
              </div>
              <pre className="max-h-[420px] flex-1 overflow-auto bg-background p-4 font-mono text-[11px] leading-relaxed text-foreground/90">
                {loadingFile ? 'Loading file...' : fileContent}
              </pre>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
