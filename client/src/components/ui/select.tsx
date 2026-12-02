import { ChevronDown } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * A native <select> in the app's input style. Native on purpose: it opens the
 * platform picker on phones and is fully keyboard- and screen-reader accessible.
 */
function Select({ className, children, ...props }: React.ComponentProps<'select'>) {
  return (
    <div className="relative inline-flex">
      <select
        data-slot="select"
        className={cn(
          'h-9 w-full appearance-none rounded-full border border-input bg-transparent pr-8 pl-3.5 text-sm outline-none transition-[border-color,box-shadow]',
          'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}

export { Select };
