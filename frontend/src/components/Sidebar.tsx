import {
  Activity,
  AudioWaveform,
  History,
  LayoutDashboard,
  Library,
  MessageSquareText,
  Mic2,
  Settings,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { StudioSection, SystemStatus } from '@/types/studio';

interface SidebarProps {
  active: StudioSection;
  onSelect: (section: StudioSection) => void;
  status: SystemStatus | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: StudioSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'cloning', label: 'Voice Cloning', icon: Mic2 },
  { id: 'tts', label: 'Text to Speech', icon: MessageSquareText },
  { id: 'library', label: 'Voice Library', icon: Library },
  { id: 'studio', label: 'Audio Studio', icon: AudioWaveform },
  { id: 'history', label: 'Generation History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ active, onSelect, status, mobileOpen, onCloseMobile }: SidebarProps) {
  const isOnline = Boolean(status?.backendOnline);
  const modelLoaded = Boolean(status?.model.loaded);

  const handleNav = (id: StudioSection) => {
    onSelect(id);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[248px] shrink-0 flex-col border-r border-border bg-surface transition-transform duration-200 lg:static lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-border px-5">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="font-display text-base font-semibold tracking-tight text-foreground whitespace-nowrap shrink-0"
          >
            VoxCPM Studio
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded p-1 text-muted-foreground hover:text-foreground lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary studio navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap',
                  isActive
                    ? 'bg-accent text-foreground'
                    : 'text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                )}
              >
                <Icon
                  className={cn('h-4 w-4 shrink-0', isActive ? 'text-primary' : 'text-muted-foreground')}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-border p-4">
          <button
            type="button"
            onClick={() => handleNav('settings')}
            className="w-full rounded-md border border-border bg-card p-3 text-left transition-colors hover:bg-surface-hover"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <Activity
                className={cn(
                  'h-3.5 w-3.5 shrink-0',
                  isOnline ? 'text-status-ok' : 'text-status-warn'
                )}
              />
              <span>{isOnline ? 'GPU Backend Connected' : 'Backend Disconnected'}</span>
            </div>
            <p className="mt-1 truncate text-[11px] text-muted-foreground">
              {isOnline
                ? modelLoaded
                  ? `VoxCPM 2 · ${status?.model.activeDevice.toUpperCase()}`
                  : 'Connected · Model idle'
                : 'Click to configure or export'}
            </p>
          </button>
        </div>
      </aside>
    </>
  );
}
