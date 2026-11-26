'use client';

import { useId, useState } from 'react';
import { getBrowserSupabase } from '@/lib/supabase/client';

// Accounts: your email and your own password. Memora emails a 6-digit code only
// twice: when you create the account (to prove the email is yours) and when
// you've forgotten your password. Every other time, email + password and you're in.

type Mode = 'register' | 'login' | 'reset';
type Step = 'start' | 'code' | 'password';
const REMEMBER = 'memora:last-login';

function remembered(): string {
  try {
    return localStorage.getItem(REMEMBER) ?? '';
  } catch {
    return '';
  }
}
function remember(value: string) {
  try {
    localStorage.setItem(REMEMBER, value);
  } catch {
    /* private mode: nothing to remember */
  }
}

async function post(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, any> }> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { ok: false, status: 0, data: { error: 'We couldn’t reach Memora just now. Check your connection and try again.' } };
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

export function QuickAccount({
  initialMode = 'register',
  cta,
  onSignedIn,
}: {
  initialMode?: Mode;
  cta?: string;
  onSignedIn: () => Promise<void> | void;
  /** Kept for older callers; email is proven with a code now, so there's nothing to wait for. */
  onNeedsEmailConfirm?: (email: string) => void;
}) {
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const [mode, setMode] = useState<Mode>(initialMode);
  const [step, setStep] = useState<Step>('start');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reset = () => {
    setError('');
    setNotice('');
  };
  const switchMode = (m: Mode) => {
    setMode(m);
    setStep('start');
    setCode('');
    setTicket('');
    setPassword('');
    reset();
  };

  async function signIn(addr: string, pw: string) {
    const supabase = getBrowserSupabase();
    if (!supabase) throw new Error('Accounts aren’t switched on yet. Your draft is safe on this device.');
    const { error } = await supabase.auth.signInWithPassword({ email: addr, password: pw });
    if (error) throw error;
    remember(addr);
    await onSignedIn();
  }

  async function sendCode() {
    const addr = email.trim().toLowerCase();
    if (!validEmail(addr)) return setError('Enter a valid email address.');
    const r = await post('/api/account/email-code', { email: addr, purpose: mode === 'reset' ? 'reset' : 'signup' });
    if (!r.ok) return setError(r.data.error || 'We couldn’t send the email. Try again in a minute.');
    setEmail(addr);
    setCode('');
    setStep('code');
    setNotice(`We sent a 6-digit code to ${addr}. It works for 10 minutes. Check spam if it isn’t there.`);
  }

  async function checkCode(value = code) {
    const digits = value.replace(/\D/g, '');
    if (digits.length !== 6) return setError('Enter the 6 digits from the email.');
    const r = await post('/api/account/email-verify', { email, code: digits, purpose: mode === 'reset' ? 'reset' : 'signup' });
    if (!r.ok) return setError(r.data.error || 'That code isn’t right.');
    setTicket(String(r.data.ticket));
    setPassword('');
    setStep('password');
    setNotice('');
  }

  async function savePassword() {
    if (password.length < 8) return setError('Use at least 8 characters.');
    const r = await post('/api/account/set-password', { ticket, password, name });
    if (!r.ok) {
      if (r.data.code === 'reverify') {
        setStep('start');
        setTicket('');
      }
      if (r.data.code === 'no_account') switchMode('register');
      return setError(r.data.error || 'We couldn’t save the password.');
    }
    await signIn(email, password);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    reset();
    setBusy(true);
    try {
      if (mode === 'login') {
        const addr = email.trim().toLowerCase();
        if (!validEmail(addr)) throw new Error('Enter the email you signed up with.');
        if (!password) throw new Error('Enter your password.');
        await signIn(addr, password);
      } else if (step === 'start') await sendCode();
      else if (step === 'code') await checkCode();
      else await savePassword();
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  }

  const passwordField = (label: string, auto: 'new-password' | 'current-password', hint?: string) => (
    <div className="field">
      <label htmlFor={id('pw')}>{label}</label>
      <div className="pw-wrap">
        <input id={id('pw')} className="input" type={show ? 'text' : 'password'} autoComplete={auto} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );

  const label =
    mode === 'login' ? 'Log in' : step === 'start' ? 'Email me a code' : step === 'code' ? 'Continue' : mode === 'reset' ? 'Save new password' : (cta ?? 'Create account');

  return (
    <form className="quick-account" onSubmit={submit} noValidate>
      {(mode === 'login' || step === 'start') && (
        <div className="field">
          <label htmlFor={id('email')}>Email address</label>
          <input
            id={id('email')}
            className="input"
            type="email"
            inputMode="email"
            autoComplete={mode === 'login' ? 'username' : 'email'}
            placeholder="you@example.com"
            value={email}
            onFocus={() => {
              if (!email && mode === 'login') setEmail(remembered());
            }}
            onChange={(e) => setEmail(e.target.value)}
          />
          {mode === 'register' && <span className="hint">We’ll email you a code once, to check it’s really you.</span>}
        </div>
      )}

      {mode === 'login' && passwordField('Password', 'current-password')}

      {mode === 'register' && step === 'start' && (
        <div className="field">
          <label htmlFor={id('name')}>
            Your name <span className="muted">(optional)</span>
          </label>
          <input id={id('name')} className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      )}

      {step === 'code' && mode !== 'login' && (
        <div className="field">
          <label htmlFor={id('code')}>6-digit code</label>
          <input
            id={id('code')}
            className="input code-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(v);
              if (v.length === 6 && !busy) {
                reset();
                setBusy(true);
                checkCode(v)
                  .catch((err) => setError(friendly(err instanceof Error ? err.message : '')))
                  .finally(() => setBusy(false));
              }
            }}
          />
        </div>
      )}

      {step === 'password' && mode !== 'login' && passwordField(mode === 'reset' ? 'New password' : 'Choose a password', 'new-password', 'At least 8 characters. Next time it’s just your email and this password.')}

      {notice && (
        <div className="note" role="status">
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="note error" role="alert">
          <span>{error}</span>
        </div>
      )}

      <button className="btn primary lg block" type="submit" disabled={busy}>
        {busy ? 'One moment…' : label}
      </button>

      <div className="quick-links">
        {mode === 'login' ? (
          <>
            <button type="button" className="text-link small" onClick={() => switchMode('reset')}>
              Forgot your password?
            </button>
            <button type="button" className="text-link small" onClick={() => switchMode('register')}>
              New here? Create an account
            </button>
          </>
        ) : step === 'code' ? (
          <>
            <button type="button" className="text-link small" onClick={() => { reset(); setBusy(true); sendCode().finally(() => setBusy(false)); }}>
              Send a new code
            </button>
            <button type="button" className="text-link small" onClick={() => { setStep('start'); reset(); }}>
              Use a different email
            </button>
          </>
        ) : (
          <button type="button" className="text-link small" onClick={() => switchMode('login')}>
            I already have an account
          </button>
        )}
      </div>
    </form>
  );
}

function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'That email and password don’t match. Check both, or tap “Forgot your password?”.';
  if (/email not confirmed/i.test(message)) return 'This email hasn’t been confirmed yet. Tap “Forgot your password?” to get a code.';
  if (/rate limit|too many/i.test(message)) return 'Too many attempts. Please wait a minute and try again.';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) return 'We couldn’t reach Memora just now. Check your connection and try again.';
  return message || 'Something went wrong. Please try again.';
}
