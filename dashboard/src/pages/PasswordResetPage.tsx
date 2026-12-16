import { useEffect, useState, type FormEvent } from 'react';
import { supabaseClient } from '../lib/supabase';

export function PasswordResetPage() {
  const [password, setPassword] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [message, setMessage] = useState('Checking your recovery link…');

  useEffect(() => {
    if (!supabaseClient) {
      setMessage('Password recovery is unavailable.');
      return;
    }

    let active = true;
    void supabaseClient.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      const hasSession = Boolean(data.session && !error);
      setReady(hasSession);
      setMessage(hasSession ? '' : 'This recovery link is invalid or expired. Request a new link in Time Tracker.');
    }).catch(() => {
      if (active) setMessage('Could not verify the recovery link. Please try again.');
    });
    return () => { active = false; };
  }, []);

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabaseClient || !ready || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const { error } = await supabaseClient.auth.updateUser({ password });
      if (error) throw error;
      setComplete(true);
      setPassword('');
      setMessage('Password updated. Return to Time Tracker and sign in with your new password.');
      await supabaseClient.auth.signOut({ scope: 'local' });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update your password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-slate-50 dark:bg-slate-950 p-5 grid place-items-center">
      <section className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 dark:text-white">
        <h1 className="text-2xl font-bold">Reset your password</h1>
        {message && <p role="status" className="text-sm">{message}</p>}
        {ready && !complete && (
          <form className="space-y-3" onSubmit={(event) => void updatePassword(event)}>
            <label htmlFor="new-password" className="block text-sm font-medium">New password</label>
            <input
              id="new-password" type="password" autoComplete="new-password" required minLength={8}
              value={password} onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-3"
            />
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-indigo-600 px-4 py-3 font-medium text-white disabled:opacity-60">
              {busy ? 'Updating…' : 'Update password'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
