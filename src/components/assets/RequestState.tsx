import { useState } from 'react';
import { ApiError, request } from '@/api/assets';
import { useSession, type CurrentUser } from '@/api/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

function SignIn({ retry }: { retry: () => void; }) {
  const session = useSession();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  return <form className="grid max-w-sm gap-3" onSubmit={async e => {
    e.preventDefault();
    const body = JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));
    setPending(true);
    try {
      const account = await request<CurrentUser>('auth/login', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
      if (session?.signedIn) session.signedIn(account);
      else retry();
    } catch { setFailed(true); }
    finally { setPending(false); }
  }}>
    <label>Email<Input required name="email" type="email" autoComplete="username" /></label>
    <label>Password<Input required name="password" type="password" autoComplete="current-password" /></label>
    <Button type="submit" disabled={pending}>Sign in</Button>
    {failed && <p role="alert">Sign-in failed. Check your credentials and connection.</p>}
  </form>;
}

export function RequestState({ error, retry }: { error?: Error; retry: () => void; }) {
  if (!error) return <div role="status" className="space-y-3 motion-safe:animate-pulse">
    <span className="sr-only">Loading…</span>
    {[1, 2, 3].map(i => <div key={i} className="h-10 rounded bg-panel-strong" />)}
  </div>;
  return <div className="space-y-4 py-4 text-sm">
    <p role="alert">{error instanceof ApiError ? error.message : 'Backend offline or unreachable.'}</p>
    {error instanceof ApiError && error.status === 401 ?
      <SignIn retry={retry} /> : <Button variant="secondary" onClick={retry}>Retry</Button>}
  </div>;
}
