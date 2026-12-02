import { cn } from '@/lib/utils';

export function SettingsSection({ title, description, children, tone }: { title: string; description?: string; children: React.ReactNode; tone?: 'danger' }) {
  return (
    <section aria-labelledby={`s-${title.replace(/\s+/g, '-').toLowerCase()}`} className="border-b px-4 py-6">
      <h2 id={`s-${title.replace(/\s+/g, '-').toLowerCase()}`} className={cn('text-lg font-semibold', tone === 'danger' && 'text-destructive')}>
        {title}
      </h2>
      {description && <p className="mt-1 max-w-[52ch] text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4 grid gap-1">{children}</div>
    </section>
  );
}

/** A label and help text on the left, a control on the right. */
export function SettingRow({ id, label, hint, children }: { id?: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-2.5">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[15px] font-medium">{label}</label>
        {hint && <p id={id ? `${id}-hint` : undefined} className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string; icon?: React.ReactNode }[];
  label: string;
  disabled?: boolean;
}

/** A small radio group drawn as joined pills. */
export function Segmented<T extends string>({ value, onChange, options, label, disabled }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-muted p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50',
              active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
