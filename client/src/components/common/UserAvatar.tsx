import { Avatar as AvatarPrimitive } from 'radix-ui';
import { cn, hueFromString, initials } from '@/lib/utils';

const SIZES = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-12 text-base',
  xl: 'size-20 text-2xl',
} as const;

interface UserAvatarProps {
  name: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  /** Shows the green presence dot. */
  online?: boolean;
  className?: string;
}

/** Photo when there is one; otherwise initials on a colour derived from the name. */
export function UserAvatar({ name, src, size = 'md', online, className }: UserAvatarProps) {
  const hue = hueFromString(name);
  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      <AvatarPrimitive.Root className={cn('relative flex shrink-0 overflow-hidden rounded-full', SIZES[size])}>
        {src && <AvatarPrimitive.Image src={src} alt="" className="aspect-square size-full object-cover" />}
        <AvatarPrimitive.Fallback
          delayMs={src ? 400 : 0}
          style={{ '--h': hue } as React.CSSProperties}
          className="flex size-full items-center justify-center bg-[oklch(0.91_0.06_var(--h))] font-semibold text-[oklch(0.34_0.09_var(--h))] dark:bg-[oklch(0.36_0.07_var(--h))] dark:text-[oklch(0.93_0.05_var(--h))]"
        >
          {initials(name)}
        </AvatarPrimitive.Fallback>
      </AvatarPrimitive.Root>
      {online && (
        <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-background bg-online" aria-label="Online" />
      )}
    </span>
  );
}
