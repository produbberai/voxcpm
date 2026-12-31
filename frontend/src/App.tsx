import { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { Toaster } from 'sonner';
import { Sidebar } from '@/components/Sidebar';
import { Button } from '@/components/ui/button';
import { Dashboard } from '@/pages/Dashboard';
import { VoiceCloning } from '@/pages/VoiceCloning';
import { TextToSpeech } from '@/pages/TextToSpeech';
import { VoiceLibrary } from '@/pages/VoiceLibrary';
import { AudioStudio } from '@/pages/AudioStudio';
import { GenerationHistory } from '@/pages/GenerationHistory';
import { Settings } from '@/pages/Settings';
import { studioApi } from '@/services/api';
import type { GenerationRecord, StudioSection, SystemStatus, VoiceProfile } from '@/types/studio';

const SECTION_LABELS: Record<StudioSection, string> = {
  dashboard: 'Dashboard',
  cloning: 'Voice Cloning',
  tts: 'Text to Speech',
  library: 'Voice Library',
  studio: 'Audio Studio',
  history: 'Generation History',
  settings: 'Settings',
};

export default function App() {
  const [section, setSection] = useState<StudioSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [history, setHistory] = useState<GenerationRecord[]>([]);
  const [preselectedVoiceId, setPreselectedVoiceId] = useState<string | null>(null);
  const [studioTrack, setStudioTrack] = useState<{
    title: string;
    subtitle: string;
    url: string | File;
    downloadName: string;
  } | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await studioApi.getSystemStatus();
      setStatus(next);
    } catch {
      // Keep last known state silently
    }
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [v, h] = await Promise.all([studioApi.getVoices(), studioApi.getHistory()]);
      setVoices(v);
      setHistory(h);
    } catch {
      // Handled gracefully with empty states
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    void refreshData();
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshStatus, refreshData]);

  const handleInspectAudio = (item: {
    title: string;
    subtitle: string;
    url: string;
    downloadName: string;
  }) => {
    setStudioTrack(item);
    setSection('studio');
  };

  const handleUseVoice = (voiceId: string, target: 'tts' | 'cloning') => {
    setPreselectedVoiceId(voiceId);
    setSection(target);
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <Toaster theme="dark" position="bottom-right" richColors />

      <Sidebar
        active={section}
        onSelect={setSection}
        status={status}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-surface px-4 lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <span className="hidden sm:inline">VoxCPM Studio</span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-medium text-foreground">{SECTION_LABELS[section]}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
            <span className="hidden font-mono sm:inline tabular-nums">
              {status?.model.id || 'openbmb/VoxCPM2'}
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-6 lg:px-7 lg:py-7">
          <div className="mx-auto w-full max-w-[1280px]">
            {section === 'dashboard' && (
              <Dashboard
                status={status}
                voices={voices}
                history={history}
                onNavigate={setSection}
                onInspectAudio={handleInspectAudio}
              />
            )}
            {section === 'cloning' && (
              <VoiceCloning
                status={status}
                voices={voices}
                initialVoiceId={preselectedVoiceId}
                onVoiceCreated={(voice) => setVoices((prev) => [voice, ...prev])}
                onGenerationCreated={(rec) => {
                  setHistory((prev) => [rec, ...prev]);
                  void refreshStatus();
                }}
                onNavigate={setSection}
              />
            )}
            {section === 'tts' && (
              <TextToSpeech
                status={status}
                voices={voices}
                initialVoiceId={preselectedVoiceId}
                onGenerationCreated={(rec) => {
                  setHistory((prev) => [rec, ...prev]);
                  void refreshStatus();
                }}
                onNavigate={setSection}
              />
            )}
            {section === 'library' && (
              <VoiceLibrary
                voices={voices}
                onVoiceCreated={(voice) => setVoices((prev) => [voice, ...prev])}
                onVoiceUpdated={(updated) =>
                  setVoices((prev) => prev.map((v) => (v.id === updated.id ? updated : v)))
                }
                onVoiceDeleted={(id) => setVoices((prev) => prev.filter((v) => v.id !== id))}
                onUseVoice={handleUseVoice}
                onInspectAudio={handleInspectAudio}
              />
            )}
            {section === 'studio' && (
              <AudioStudio
                voices={voices}
                history={history}
                activeTrack={studioTrack}
                onSelectTrack={setStudioTrack}
              />
            )}
            {section === 'history' && (
              <GenerationHistory
                history={history}
                onDeleted={(id) => setHistory((prev) => prev.filter((h) => h.id !== id))}
                onInspectAudio={handleInspectAudio}
              />
            )}
            {section === 'settings' && (
              <Settings status={status} onRefreshStatus={refreshStatus} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
