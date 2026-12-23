import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../lib/cn';

/** Copies a text; a tick shows that it worked. */
export function CopyButton({ text, label, showLabel, className }: { text: string; label: string; showLabel?: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={copy}
      className={cn('inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-1.5 text-[13px] text-muted transition-colors hover:bg-surface-3/70 hover:text-text', className)}
    >
      {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
      {showLabel && label}
    </button>
  );
}
