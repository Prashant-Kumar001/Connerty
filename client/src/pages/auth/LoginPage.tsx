import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Field, PasswordInput, fieldA11y } from '@/components/common/Field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getErrorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';

const schema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or username'),
  password: z.string().min(1, 'Enter your password'),
  totp: z.string().trim().optional(),
});
type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const login = useAuth((s) => s.login);
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const [needsCode, setNeedsCode] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    if (needsCode && !values.totp) {
      setError('totp', { message: 'Enter the code from your authenticator app' });
      return;
    }
    try {
      const result = await login({ identifier: values.identifier, password: values.password, ...(values.totp ? { totp: values.totp } : {}) });
      if (result.requiresTwoFactor) {
        setNeedsCode(true);
        return;
      }
      navigate(from, { replace: true });
    } catch (err) {
      setFormError(getErrorMessage(err));
    }
  });

  return (
    <div>
      <h1 className="text-3xl font-semibold">{needsCode ? 'Two-step check' : 'Welcome back'}</h1>
      <p className="mt-2 text-muted-foreground">
        {needsCode ? 'Enter the 6-digit code from your authenticator app, or one of your recovery codes.' : 'Log in to see what your people are saying.'}
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-5">
        {formError && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
            {formError}
          </p>
        )}

        {/* Both credentials stay in the form while the code field is showing, so submit re-sends them. */}
        <div className={needsCode ? 'hidden' : 'grid gap-5'}>
          <Field label="Email or username" htmlFor="identifier" error={errors.identifier?.message}>
            <Input {...fieldA11y('identifier', errors.identifier?.message)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus {...register('identifier')} />
          </Field>
          <Field
            label="Password"
            htmlFor="password"
            error={errors.password?.message}
            action={
              <Link to="/forgot-password" className="text-[13px] font-medium text-link underline-offset-4 hover:underline">
                Forgot password?
              </Link>
            }
          >
            <PasswordInput {...fieldA11y('password', errors.password?.message)} autoComplete="current-password" {...register('password')} />
          </Field>
        </div>

        {needsCode && (
          <Field label="Authentication code" htmlFor="totp" error={errors.totp?.message} hint="Lost your phone? Use a recovery code instead.">
            <Input
              {...fieldA11y('totp', errors.totp?.message)}
              inputMode="text"
              autoComplete="one-time-code"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              placeholder="123456"
              className="tnum text-center text-lg tracking-[0.3em]"
              {...register('totp')}
            />
          </Field>
        )}

        <Button type="submit" size="lg" disabled={isSubmitting} className="w-full">
          {isSubmitting ? <Loader2 className="animate-spin" /> : needsCode ? <ShieldCheck /> : null}
          {needsCode ? 'Verify and log in' : 'Log in'}
        </Button>

        {needsCode && (
          <Button variant="ghost" onClick={() => { setNeedsCode(false); setFormError(null); }}>
            Use a different account
          </Button>
        )}
      </form>

      <p className="mt-8 text-center text-[15px] text-muted-foreground">
        New to Connectly?{' '}
        <Link to="/register" className="font-semibold text-foreground underline underline-offset-4 decoration-primary decoration-2 hover:decoration-foreground">
          Create an account
        </Link>
      </p>
    </div>
  );
}
