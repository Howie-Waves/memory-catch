import { useState } from 'react';
import { domainInitial } from '@memory-catch/client';
import { cn } from '../lib/cn';

// quiet colours that stand apart from each other and carry white letters
const PALETTE = ['#5b6b8c', '#3b7281', '#477553', '#8f6229', '#a04e48', '#77598f', '#476f6d', '#8f5069'];

function colorFor(domain: string): string {
  let hash = 0;
  for (const ch of domain) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length]!;
}

/** Site icon with a lettered fallback (many favicons are unavailable offline or blocked). */
export function Favicon({ src, domain, size = 18, className }: { src: string | null | undefined; domain: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn('shrink-0 rounded-sm', className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-sm font-semibold text-white', className)}
      style={{ width: size, height: size, fontSize: size * 0.58, background: colorFor(domain) }}
    >
      {domainInitial(domain)}
    </span>
  );
}
