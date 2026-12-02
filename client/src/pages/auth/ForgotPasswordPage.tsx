import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Loader2, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Field, fieldA11y } from '@/components/common/Field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, getErrorMessage } from '@/lib/api';
import { emailSchema } from '@/lib/schemas';

const schema = z.object({ email: emailSchema });
type FormValues = z.input<typeof schema>;

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async ({ email }) => {
    setFormError(null);
    try {
      await api.post('/auth/forgot-password', { email });
      setSentTo(email);
    } catch (err) {
      setFormError(getErrorMessage(err));
    }
  });

  if (sentTo) {
    return (
      <div>
        <span className="mb-5 flex size-12 items-center justify-center rounded-full bg-primary/20 text-foreground">
          <MailCheck className="size-6" />
        </span>
        <h1 className="text-3xl font-semibold">Check your email</h1>
        <p className="mt-2 text-muted-foreground">
          If an account exists for <span className="font-medium text-foreground">{sentTo}</span>, a reset link is on its way. It expires in 30 minutes.
        </p>
        <Button asChild variant="outline" size="lg" className="mt-8 w-full">
          <Link to="/login">Back to log in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold">Reset your password</h1>
      <p className="mt-2 text-muted-foreground">Enter your email and we'll send you a link to choose a new password.</p>

      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-5">
        {formError && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
            {formError}
          </p>
        )}
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input {...fieldA11y('email', errors.email?.message)} type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} autoFocus {...register('email')} />
        </Field>
        <Button type="submit" size="lg" disabled={isSubmitting} className="w-full">
          {isSubmitting && <Loader2 className="animate-spin" />}
          Send reset link
        </Button>
      </form>

      <Link to="/login" className="mt-8 inline-flex items-center gap-1.5 text-[15px] font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to log in
      </Link>
    </div>
  );
}
