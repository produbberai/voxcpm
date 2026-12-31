import { useState } from 'react';
import { AudioWaveform, Download, Play, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/fields';
import { studioApi } from '@/services/api';
import { formatBytes, formatDuration, formatRelativeDate, languageLabel, modeLabel } from '@/lib/utils';
import type { GenerationRecord } from '@/types/studio';

interface GenerationHistoryProps {
  history: GenerationRecord[];
  onDeleted: (id: string) => void;
  onInspectAudio: (item: { title: string; subtitle: string; url: string; downloadName: string }) => void;
}

export function GenerationHistory({ history, onDeleted, onInspectAudio }: GenerationHistoryProps) {
  const [query, setQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'clone' | 'tts' | 'voice_design'>('all');

  const filtered = history.filter((item) => {
    const matchesMode =
      modeFilter === 'all' ||
      (modeFilter === 'clone' ? item.mode === 'clone' || item.mode === 'ultimate_clone' : item.mode === modeFilter);
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      item.text.toLowerCase().includes(q) ||
      item.voiceName.toLowerCase().includes(q) ||
      item.language.toLowerCase().includes(q);
    return matchesMode && matchesQuery;
  });

  const handleDelete = async (id: string) => {
    try {
      await studioApi.deleteHistory(id);
      onDeleted(id);
      toast.success('Deleted generation record.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete record.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Generation History
        </h1>
        <p className="text-sm text-muted-foreground">
          Review, replay, download, or clean up completed VoxCPM 2 synthesis outputs.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by script text or voice..."
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'clone', label: 'Voice Clone' },
              { id: 'tts', label: 'TTS' },
              { id: 'voice_design', label: 'Voice Design' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModeFilter(tab.id)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                modeFilter === tab.id
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <AudioWaveform className="h-8 w-8 text-muted-foreground/50" />
              <p className="mt-3 text-sm font-medium text-foreground">
                {history.length === 0 ? 'No synthesis history yet' : 'No records match your filter'}
              </p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">
                Completed speech generations from your VoxCPM 2 backend appear here with full
                parameters and WAV downloads.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Script</th>
                    <th className="px-3 py-3 font-medium">Voice</th>
                    <th className="px-3 py-3 font-medium">Mode</th>
                    <th className="px-3 py-3 font-medium">Language</th>
                    <th className="px-3 py-3 text-right font-medium">Duration</th>
                    <th className="px-3 py-3 text-right font-medium">Size</th>
                    <th className="px-3 py-3 text-right font-medium">RTF</th>
                    <th className="px-3 py-3 text-right font-medium">Created</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((item) => (
                    <tr key={item.id} className="transition-colors hover:bg-surface-hover">
                      <td className="max-w-[260px] truncate px-5 py-3 text-foreground khmer-text">
                        {item.text}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                        {item.voiceName}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                        {modeLabel(item.mode)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                        {languageLabel(item.language)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-foreground tabular-nums">
                        {formatDuration(item.durationSeconds)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-muted-foreground tabular-nums">
                        {formatBytes(item.fileSizeBytes)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-muted-foreground tabular-nums">
                        {item.rtf > 0 ? `${item.rtf.toFixed(2)}×` : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-muted-foreground tabular-nums">
                        {formatRelativeDate(item.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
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
                          <Button type="button" variant="ghost" size="icon-sm" asChild>
                            <a href={item.audioUrl} download={item.filename} aria-label="Download WAV">
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Delete record"
                            onClick={() => void handleDelete(item.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
