'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function LoginPage() {
  const { login, user, ready } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (ready && user) router.replace('/dashboard');
  }, [ready, user, router]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <form
        className="w-full max-w-sm rounded-xl border border-line bg-white p-8"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await login(email, password);
            router.replace('/dashboard');
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-lg font-bold text-white">S</div>
          <div>
            <div className="text-lg font-bold">SchoolOS</div>
            <div className="text-[13px] text-muted">Staff sign in</div>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <Field label="Email">
            <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" error={error}>
            <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button variant="primary" type="submit" loading={busy} className="mt-2 h-11">
            Sign in
          </Button>
          <p className="text-center text-xs text-muted">Parents and students: use the SchoolOS mobile app.</p>
        </div>
      </form>
    </main>
  );
}
