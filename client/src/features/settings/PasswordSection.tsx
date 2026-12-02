import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Field, fieldA11y, PasswordInput, PasswordStrength } from '@/components/common/Field';
import { Button } from '@/components/ui/button';
import { api, ApiError, getErrorMessage } from '@/lib/api';
import { applyServerErrors, passwordSchema } from '@/lib/schemas';
import { SettingsSection } from './SettingsSection';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: passwordSchema,
    confirm: z.string(),
  })
  .refine((d) => d.newPassword === d.confirm, { path: ['confirm'], message: "Passwords don't match" })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ['newPassword'], message: 'Choose a password you have not used here before' });

type Values = z.infer<typeof schema>;

export function PasswordSection() {
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  const { register, handleSubmit, setError, reset, watch, formState: { errors } } = form;

  const change = useMutation({
    mutationFn: (v: Values) => api.post('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword }),
    onSuccess: () => {
      reset();
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('Password changed', { description: 'You were signed out on all your other devices.' });
    },
    onError: (err) => {
      if (applyServerErrors(err, setError, ['currentPassword', 'newPassword'])) return;
      if (err instanceof ApiError && err.code === 'INVALID_CREDENTIALS') return setError('currentPassword', { message: err.message });
      toast.error(getErrorMessage(err));
    },
  });

  return (
    <SettingsSection title="Password" description="Changing your password signs you out everywhere else.">
      <form onSubmit={handleSubmit((v) => change.mutate(v))} noValidate className="grid max-w-sm gap-4">
        <Field label="Current password" htmlFor="currentPassword" error={errors.currentPassword?.message}>
          <PasswordInput {...fieldA11y('currentPassword', errors.currentPassword?.message)} autoComplete="current-password" {...register('currentPassword')} />
        </Field>
        <Field label="New password" htmlFor="newPassword" error={errors.newPassword?.message}>
          <PasswordInput {...fieldA11y('newPassword', errors.newPassword?.message)} autoComplete="new-password" {...register('newPassword')} />
          <PasswordStrength password={watch('newPassword')} />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm" error={errors.confirm?.message}>
          <PasswordInput {...fieldA11y('confirm', errors.confirm?.message)} autoComplete="new-password" {...register('confirm')} />
        </Field>
        <div>
          <Button type="submit" variant="ink" disabled={change.isPending}>
            {change.isPending && <Loader2 className="animate-spin" />} Change password
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}
