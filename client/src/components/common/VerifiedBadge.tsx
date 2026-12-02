import { BadgeCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

export function VerifiedBadge({ className }: { className?: string }) {
  return (
    <BadgeCheck
      role="img"
      aria-label="Verified account"
      className={cn('inline size-[1.05em] shrink-0 fill-primary stroke-primary-foreground', className)}
    />
  );
}
