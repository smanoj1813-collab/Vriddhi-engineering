// Render the private app only after checking the one-time-password claim.
// This is a UI gate, not a substitute for server authorization.
import { useEffect, useState, type ReactNode } from 'react';
import { KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ChangePasswordForm from '@/shared/components/ChangePasswordForm';

export default function MustChangePasswordGate({ children }: { children: ReactNode }) {
  const { firebaseUser, logout } = useAuth();
  const [status, setStatus] = useState<'checking' | 'rotate' | 'ready' | 'failed'>('checking');

  useEffect(() => {
    if (!firebaseUser) return;
    let cancelled = false;
    firebaseUser.getIdTokenResult().then(({ claims }) => {
      if (!cancelled) setStatus(claims.mustChangePassword === true ? 'rotate' : 'ready');
    }).catch(() => { if (!cancelled) setStatus('failed'); });
    return () => { cancelled = true; };
  }, [firebaseUser]);

  if (!firebaseUser || status === 'ready') return <>{children}</>;
  if (status === 'checking') return <p role="status">Checking sign-in…</p>;
  if (status === 'failed') return (
    <div className="p-6" role="alert">
      Could not verify your sign-in. <button onClick={() => void logout()}>Sign out and try again</button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcp-title"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#131b2e] border border-slate-200 dark:border-slate-700 shadow-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3 mb-2">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 dark:bg-amber-500/15">
            <KeyRound className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          </span>
          <div className="min-w-0">
            <h2 id="mcp-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Set your own password
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              You are signed in with a one-time password issued by an administrator.
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">
          One-time passwords are shared over chat or email, so anyone who has seen yours
          could sign in as you. Choose a personal password now — your administrator
          cannot see it, and it never leaves Firebase Authentication.
        </p>

        <ChangePasswordForm bare onDone={() => setStatus('ready')} />

        <button
          type="button"
          onClick={() => void logout()}
          className="mt-4 w-full py-2.5 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
