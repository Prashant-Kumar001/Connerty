import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { Field, PasswordInput, PasswordStrength, fieldA11y } from '@/components/common/Field';
import { Button } from '@/components/ui/button';
import { api, getErrorMessage } from '@/lib/api';
import { applyServerErrors, passwordSchema } from '@/lib/schemas';

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: "Passwords don't match" });
type FormValues = z.input<typeof schema>;

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), mode: 'onTouched' });
  const password = useWatch({ control, name: 'password' }) ?? '';

  if (token.length < 20) {
    return (
      <div>
        <span className="mb-5 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="text-3xl font-semibold">This link isn't valid</h1>
        <p className="mt-2 text-muted-foreground">The reset link is incomplete or has expired. Request a new one and use it within 30 minutes.</p>
        <Button asChild size="lg" className="mt-8 w-full">
          <Link to="/forgot-password">Request a new link</Link>
        </Button>
      </div>
    );
  }

  const onSubmit = handleSubmit(async ({ password }) => {
    setFormError(null);
    try {
      await api.post('/auth/reset-password', { token, password });
      toast.success('Password updated', { description: 'Log in with your new password. Other devices were signed out.' });
      navigate('/login', { replace: true });
    } catch (err) {
      if (!applyServerErrors(err, setError, ['password'])) setFormError(getErrorMessage(err));
    }
  });

  return (
    <div>
      <h1 className="text-3xl font-semibold">Choose a new password</h1>
      <p className="mt-2 text-muted-foreground">You'll be signed out everywhere else once it's changed.</p>

      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-5">
        {formError && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
            {formError}
          </p>
        )}
        <Field label="New password" htmlFor="password" error={errors.password?.message}>
          <PasswordInput {...fieldA11y('password', errors.password?.message)} autoComplete="new-password" autoFocus {...register('password')} />
        </Field>
        <PasswordStrength password={password} />
        <Field label="Confirm password" htmlFor="confirm" error={errors.confirm?.message}>
          <PasswordInput {...fieldA11y('confirm', errors.confirm?.message)} autoComplete="new-password" {...register('confirm')} />
        </Field>
        <Button type="submit" size="lg" disabled={isSubmitting} className="w-full">
          {isSubmitting && <Loader2 className="animate-spin" />}
          Update password
        </Button>
      </form>
    </div>
  );
}
