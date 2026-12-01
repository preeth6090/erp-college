'use client';

import { useActionState } from 'react';
import { login, type LoginState } from '@/actions/auth';
import { SubmitButton } from '@/components/forms';
import { inputCls } from '@/components/ui';

const STALE = 'A newer version of VidyaOS is live — reloading this page, then please sign in again.';

// A sign-in tab opened before a deploy posts to an action the new build no longer has, and the button would spin forever.
async function signIn(prev: LoginState, fd: FormData): Promise<LoginState> {
  try {
    return await login(prev, fd);
  } catch (e) {
    if (String((e as { digest?: unknown })?.digest ?? '').startsWith('NEXT_')) throw e;
    const email = String(fd.get('email') ?? '');
    if (/was not found on the server/.test(String((e as Error)?.message))) {
      setTimeout(() => window.location.reload(), 1200);
      return { error: STALE, email };
    }
    return { error: 'Could not reach the server. Check your connection and try again.', email };
  }
}

export function LoginForm() {
  const [state, action] = useActionState(signIn, null);
  return (
    <form action={action} className="space-y-4">
      {state?.error && <div className={`rounded-lg border px-3 py-2 text-sm ${state.error === STALE ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>{state.error}</div>}
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-700">Email Address</span>
        <input name="email" type="email" required autoFocus autoComplete="email" defaultValue={state?.email} placeholder="you@college.edu.in" className={inputCls} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-700">Password</span>
        <input name="password" type="password" required autoComplete="current-password" placeholder="••••••••" className={inputCls} />
      </label>
      <SubmitButton className="w-full py-2.5 text-sm">Sign In</SubmitButton>
    </form>
  );
}
