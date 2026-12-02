import { cn } from '@/lib/utils';

/** Two rings that overlap: the connection. The right ring is the accent colour. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 28" role="img" aria-label="Connectly" className={cn('h-7 w-auto', className)} fill="none" strokeWidth="4.2">
      <circle cx="13" cy="14" r="10.5" stroke="currentColor" />
      <circle cx="27" cy="14" r="10.5" stroke="var(--primary)" />
    </svg>
  );
}

export function Logo({ className, markClassName, wordmark = true }: { className?: string; markClassName?: string; wordmark?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark className={markClassName} />
      {wordmark && <span className="font-display text-[22px] leading-none font-semibold tracking-tight">connectly</span>}
    </span>
  );
}
