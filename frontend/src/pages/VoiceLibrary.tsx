import { useRef, useState } from 'react';
import { AudioWaveform, Loader2, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Label, Textarea } from '@/components/ui/fields';
import { WaveformPlayer } from '@/components/WaveformPlayer';
import { ConsentNotice } from '@/components/ConsentNotice';
import { studioApi } from '@/services/api';
import { formatBytes, formatRelativeDate, languageLabel } from '@/lib/utils';
import type { VoiceProfile } from '@/types/studio';

interface VoiceLibraryProps {
  voices: VoiceProfile[];
  onVoiceCreated: (voice: VoiceProfile) => void;
  onVoiceUpdated: (voice: VoiceProfile) => void;
  onVoiceDeleted: (id: string) => void;
  onUseVoice: (voiceId: string, target: 'tts' | 'cloning') => void;
  onInspectAudio: (item: { title: string; subtitle: string; url: string; downloadName: string }) => void;
}

export function VoiceLibrary({
  voices,
  onVoiceCreated,
  onVoiceUpdated,
  onVoiceDeleted,
  onUseVoice,
  onInspectAudio,
}: VoiceLibraryProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'upload' | 'recording'>('all');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadLang, setUploadLang] = useState('multilingual');
  const [uploadTranscript, setUploadTranscript] = useState('');
  const [uploadConsent, setUploadConsent] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const [editing, setEditing] = useState<VoiceProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editTranscript, setEditTranscript] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const [deleting, setDeleting] = useState<VoiceProfile | null>(null);

  const filtered = voices.filter((v) => {
    const matchesSource = sourceFilter === 'all' || v.source === sourceFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      v.name.toLowerCase().includes(q) ||
      v.language.toLowerCase().includes(q) ||
      v.description.toLowerCase().includes(q);
    return matchesSource && matchesQuery;
  });

  const handleUploadSubmit = async () => {
    if (!uploadFile || !uploadConsent) return;
    setIsUploading(true);
    try {
      const form = new FormData();
      form.append('file', uploadFile);
      form.append('name', uploadName.trim() || uploadFile.name.replace(/\.[^.]+$/, ''));
      form.append('language', uploadLang);
      form.append('source', 'upload');
      form.append('prompt_transcript', uploadTranscript.trim());
      form.append('consent_confirmed', 'true');
      const created = await studioApi.uploadVoice(form);
      onVoiceCreated(created);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadName('');
      setUploadTranscript('');
      setUploadConsent(false);
      toast.success(`Added "${created.name}" to Voice Library.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRenameSubmit = async () => {
    if (!editing || !editName.trim()) return;
    setIsSaving(true);
    try {
      const updated = await studioApi.updateVoice(editing.id, {
        name: editName.trim(),
        promptTranscript: editTranscript.trim(),
      });
      onVoiceUpdated(updated);
      setEditing(null);
      toast.success('Voice profile updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleting) return;
    try {
      await studioApi.deleteVoice(deleting.id);
      onVoiceDeleted(deleting.id);
      setDeleting(null);
      toast.success('Voice profile deleted.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Voice Library
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage saved reference voice profiles, acoustic metadata, and transcripts.
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => setUploadOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          Upload Voice Sample
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved voices..."
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5">
          {(['all', 'upload', 'recording'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSourceFilter(tab)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                sourceFilter === tab
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab === 'all' ? 'All Profiles' : tab === 'upload' ? 'Uploads' : 'Recordings'}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <AudioWaveform className="h-8 w-8 text-muted-foreground/50" />
            <p className="mt-3 text-sm font-medium text-foreground">
              {voices.length === 0 ? 'Your voice library is empty' : 'No matching voice profiles'}
            </p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground leading-relaxed">
              {voices.length === 0
                ? 'Upload a clean 5–15 second WAV, MP3, or FLAC reference recording with permission attestation to build your library.'
                : 'Try adjusting your search or filter.'}
            </p>
            {voices.length === 0 && (
              <Button type="button" size="sm" className="mt-4" onClick={() => setUploadOpen(true)}>
                <Upload className="h-3.5 w-3.5" />
                Add First Voice Profile
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filtered.map((voice) => (
            <Card key={voice.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
                <div className="min-w-0">
                  <CardTitle className="truncate text-base">{voice.name}</CardTitle>
                  <CardDescription className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                    <span>{languageLabel(voice.language)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{voice.source === 'recording' ? 'Microphone' : 'Uploaded'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{voice.analysis.durationSeconds.toFixed(1)}s</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(voice.fileSizeBytes)}</span>
                  </CardDescription>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Rename voice profile"
                    onClick={() => {
                      setEditing(voice);
                      setEditName(voice.name);
                      setEditTranscript(voice.promptTranscript);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Delete voice profile"
                    onClick={() => setDeleting(voice)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-3">
                <WaveformPlayer
                  src={voice.audioUrl}
                  downloadName={voice.filename}
                  height={52}
                  compact
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums">
                    {voice.analysis.sampleRate / 1000} kHz · RMS {voice.analysis.rmsDb.toFixed(1)} dB
                    {voice.analysis.estimatedF0Hz ? ` · F0 ${voice.analysis.estimatedF0Hz} Hz` : ''}
                  </span>
                  <span className="tabular-nums">Added {formatRelativeDate(voice.createdAt)}</span>
                </div>

                {voice.promptTranscript && (
                  <p className="truncate text-xs text-muted-foreground khmer-text">
                    Transcript: {voice.promptTranscript}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => onUseVoice(voice.id, 'cloning')}
                  >
                    Clone Voice
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onUseVoice(voice.id, 'tts')}
                  >
                    Use in TTS
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      onInspectAudio({
                        title: voice.name,
                        subtitle: `${voice.analysis.sampleRate / 1000} kHz reference sample`,
                        url: voice.audioUrl,
                        downloadName: voice.filename,
                      })
                    }
                  >
                    Inspect in Studio
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Upload Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Upload Reference Voice</DialogTitle>
            <DialogDescription>
              Audio is normalized to 16 kHz mono PCM WAV and analyzed with FFmpeg.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Audio File (WAV, MP3, FLAC)</Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Choose File
                </Button>
                <span className="truncate text-xs text-muted-foreground">
                  {uploadFile ? `${uploadFile.name} (${formatBytes(uploadFile.size)})` : 'No file selected'}
                </span>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".wav,.mp3,.flac,.ogg,.m4a,.webm,audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setUploadFile(f);
                      if (!uploadName) setUploadName(f.name.replace(/\.[^.]+$/, ''));
                    }
                  }}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="lib-name">Profile Name</Label>
                <Input
                  id="lib-name"
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  placeholder="Speaker name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lib-lang">Language</Label>
                <select
                  id="lib-lang"
                  value={uploadLang}
                  onChange={(e) => setUploadLang(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="multilingual">Multilingual</option>
                  <option value="km">Khmer</option>
                  <option value="en">English</option>
                  <option value="zh">Chinese</option>
                  <option value="ja">Japanese</option>
                  <option value="ko">Korean</option>
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lib-transcript">Reference Transcript (optional)</Label>
              <Textarea
                id="lib-transcript"
                rows={2}
                className="min-h-[64px] khmer-text"
                value={uploadTranscript}
                onChange={(e) => setUploadTranscript(e.target.value)}
                placeholder="Exact transcript for Hi-Fi continuation cloning..."
              />
            </div>
            <ConsentNotice checked={uploadConsent} onChange={setUploadConsent} id="lib-consent" />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!uploadFile || !uploadConsent || isUploading}
              onClick={() => void handleUploadSubmit()}
            >
              {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save Profile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename / Edit Dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Voice Profile</DialogTitle>
            <DialogDescription>Update profile name or reference transcript.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-voice-name">Profile Name</Label>
              <Input
                id="edit-voice-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-voice-transcript">Reference Transcript</Label>
              <Textarea
                id="edit-voice-transcript"
                className="min-h-[76px] khmer-text"
                value={editTranscript}
                onChange={(e) => setEditTranscript(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={isSaving} onClick={() => void handleRenameSubmit()}>
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <Dialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Voice Profile</DialogTitle>
            <DialogDescription>
              This permanently removes &ldquo;{deleting?.name}&rdquo; and its stored reference WAV
              file from disk.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleDeleteConfirm()}>
              Delete Profile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
