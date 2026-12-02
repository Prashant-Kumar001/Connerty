import { CircleCheck, Loader2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { api, getErrorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';

type State = { kind: 'working' } | { kind: 'done' } | { kind: 'failed'; message: string };

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const status = useAuth((s) => s.status);
  const patchUser = useAuth((s) => s.patchUser);
  const [state, setState] = useState<State>(token.length < 20 ? { kind: 'failed', message: 'This verification link is incomplete.' } : { kind: 'working' });
  // React StrictMode runs effects twice in development; a token can only be used once.
  const started = useRef(false);

  useEffect(() => {
    if (token.length < 20 || started.current) return;
    started.current = true;
    api
      .post('/auth/verify-email', { token })
      .then(() => {
        patchUser({ emailVerified: true });
        setState({ kind: 'done' });
      })
      .catch((err) => setState({ kind: 'failed', message: getErrorMessage(err) }));
  }, [token, patchUser]);

  const home = status === 'authenticated' ? '/' : '/login';

  if (state.kind === 'working') {
    return (
      <div role="status" className="flex flex-col items-start">
        <Loader2 className="mb-5 size-8 animate-spin text-muted-foreground" />
        <h1 className="text-3xl font-semibold">Verifying your email…</h1>
      </div>
    );
  }

  if (state.kind === 'done') {
    return (
      <div>
        <span className="mb-5 flex size-12 items-center justify-center rounded-full bg-online/20 text-online">
          <CircleCheck className="size-6" />
        </span>
        <h1 className="text-3xl font-semibold">Email verified</h1>
        <p className="mt-2 text-muted-foreground">You can now post, comment and send messages.</p>
        <Button asChild size="lg" className="mt-8 w-full">
          <Link to={home}>{status === 'authenticated' ? 'Go to your feed' : 'Log in'}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <span className="mb-5 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <TriangleAlert className="size-6" />
      </span>
      <h1 className="text-3xl font-semibold">We couldn't verify that link</h1>
      <p className="mt-2 text-muted-foreground">{state.message} Links expire after 24 hours and work once. Log in and request a new one from the banner at the top of your feed.</p>
      <Button asChild size="lg" variant="outline" className="mt-8 w-full">
        <Link to={home}>{status === 'authenticated' ? 'Go to your feed' : 'Log in'}</Link>
      </Button>
    </div>
  );
}
