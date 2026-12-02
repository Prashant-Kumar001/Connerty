import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import type { SelfUser } from '@/lib/types';
import { useAuth } from '@/stores/auth';

export type ProfilePatch = Partial<Pick<SelfUser, 'name' | 'bio' | 'location' | 'website' | 'isPrivate'>> & { settings?: Partial<SelfUser['settings']> };

/** PATCH /users/me with an optimistic update; the previous values come back if the server says no. */
export function usePatchProfile(options: { quiet?: boolean } = {}) {
  return useMutation({
    mutationFn: async (patch: ProfilePatch) => (await api.patch<{ user: SelfUser }>('/users/me', patch)).data.user,
    onMutate: (patch) => {
      const previous = useAuth.getState().user;
      if (previous) {
        const { settings, ...rest } = patch;
        useAuth.getState().patchUser({ ...rest, ...(settings ? { settings: { ...previous.settings, ...settings } } : {}) });
      }
      return { previous };
    },
    onError: (err, _patch, context) => {
      if (context?.previous) useAuth.getState().setUser(context.previous);
      toast.error(getErrorMessage(err, "Couldn't save that change."));
    },
    onSuccess: (user) => {
      useAuth.getState().setUser(user);
      if (!options.quiet) toast.success('Saved');
    },
  });
}
