import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

/** Small status label. Always carries text, so meaning never depends on colour alone. */
const badgeVariants = cva('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3', {
  variants: {
    tone: {
      neutral: 'bg-muted text-muted-foreground',
      outline: 'border text-foreground',
      accent: 'bg-primary/20 text-foreground',
      good: 'bg-online/15 text-foreground',
      danger: 'bg-destructive/12 text-destructive',
      ink: 'bg-foreground text-background',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type BadgeProps = React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}
