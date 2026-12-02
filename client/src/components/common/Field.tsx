import { Eye, EyeOff } from 'lucide-react';
import * as React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface FieldProps {
  label: string;
  htmlFor: string;
  error?: string | undefined;
  hint?: React.ReactNode;
  /** Sits on the label row's right side, e.g. "Forgot password?". */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/** Label + control + inline error. The error is announced to screen readers when it appears. */
export function Field({ label, htmlFor, error, hint, action, children, className }: FieldProps) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={htmlFor}>{label}</Label>
        {action}
      </div>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Spreads onto an Input so assistive tech links it to its error message. */
export const fieldA11y = (id: string, error?: string) => ({
  id,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-error` : undefined,
});

export const PasswordInput = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(function PasswordInput(
  { className, ...props },
  ref,
) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={visible ? 'text' : 'password'} className={cn('pr-11', className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
});

/** Four-segment meter that mirrors the server's password rules. */
export function PasswordStrength({ password }: { password: string }) {
  const checks = [
    { ok: password.length >= 10, label: '10+ characters' },
    { ok: /[a-z]/.test(password) && /[A-Z]/.test(password), label: 'upper and lower case' },
    { ok: /\d/.test(password), label: 'a number' },
    { ok: /[^A-Za-z0-9]/.test(password) || password.length >= 16, label: 'a symbol or 16+ characters' },
  ];
  const score = password ? checks.filter((c) => c.ok).length : 0;
  const missing = checks.filter((c) => !c.ok).map((c) => c.label);
  const tone = score <= 1 ? 'bg-destructive' : score === 2 ? 'bg-primary/60' : score === 3 ? 'bg-primary' : 'bg-online';

  return (
    <div className="grid gap-1.5" aria-live="polite">
      <div className="flex gap-1.5" aria-hidden="true">
        {checks.map((_, i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full bg-muted transition-colors', i < score && tone)} />
        ))}
      </div>
      <p className="text-[13px] text-muted-foreground">
        {!password ? 'Use at least 10 characters with upper and lower case letters and a number.' : missing.length ? `Add ${missing.join(', ')}.` : 'Strong password.'}
      </p>
    </div>
  );
}
