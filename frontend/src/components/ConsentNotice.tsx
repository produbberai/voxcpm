import { ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ConsentNoticeProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  id?: string;
  className?: string;
}

export function ConsentNotice({
  checked,
  onChange,
  id = 'voice-consent-checkbox',
  className,
}: ConsentNoticeProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface p-3.5 text-xs transition-colors hover:border-border/80',
        className
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[#e5953a]"
      />
      <div className="space-y-1 leading-relaxed">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" />
          <span>Voice Ownership &amp; Permission Attestation</span>
        </div>
        <p className="text-muted-foreground">
          I confirm that I own this voice or have explicit permission from the speaker to upload,
          store, and synthesize speech from this reference sample.
        </p>
      </div>
    </label>
  );
}
