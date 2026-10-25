import 'server-only';

import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

// Email codes, sent through Resend. Used twice in a person's life with Memora:
// to prove the address is theirs when they create an account, and when they've
// forgotten their password. Every other sign-in is email + their own password.
//
// After a correct code the browser gets a short-lived ticket (signed, 30
// minutes) that allows exactly one thing: choosing a password for that email.

export type EmailPurpose = 'signup' | 'reset';
export const CODE_MINUTES = 10;
export const MAX_TRIES = 5;
const TICKET_MINUTES = 30;

const env = (k: string) => process.env[k]?.trim() ?? '';
export const emailOn = () => Boolean(env('RESEND_API_KEY'));
const secret = () => env('MEMORA_LINK_SECRET');

export function normaliseEmail(input: unknown): string | null {
  const e = String(input ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200 ? e : null;
}

const hashCode = (email: string, purpose: EmailPurpose, code: string) =>
  createHash('sha256').update(`email-code:${purpose}:${email}:${code}:${secret()}`).digest('hex');
export const hashIp = (ip: string) => createHash('sha256').update(`ip:${ip}:${secret()}`).digest('hex').slice(0, 32);

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function sendMail(to: string, subject: string, html: string): Promise<boolean> {
  if (!emailOn()) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('MAIL_FROM') || 'Memora Funerals <hello@memorafunerals.co.za>', to: [to], subject, html }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

function codeEmail(code: string, purpose: EmailPurpose): string {
  const why = purpose === 'reset' ? 'Use it to choose a new password.' : 'Use it to finish creating your account.';
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1b1b1b;line-height:1.55">
  <p style="font-family:Georgia,serif;font-size:22px;color:#5b4a2f;margin:0 0 18px">Memora</p>
  <p>Your code:</p>
  <p style="font-size:34px;letter-spacing:8px;font-weight:bold;margin:8px 0 14px">${escapeHtml(code)}</p>
  <p>${why} It works for ${CODE_MINUTES} minutes.</p>
  <p style="color:#777;font-size:13px">Didn't ask for this? You can ignore this email. Nothing changes without the code.</p></div>`;
}

export type SendResult = 'sent' | 'slow_down' | 'email_off' | 'failed';

/**
 * Sends a code. For a reset, a code only goes out when an account exists, but
 * the answer is the same either way so nobody can test which emails have accounts.
 */
export async function sendEmailCode(admin: SupabaseClient, email: string, purpose: EmailPurpose, ip: string, accountExists: boolean): Promise<SendResult> {
  if (!emailOn() || !secret()) return 'email_off';
  const ipHash = hashIp(ip);
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const hour = new Date(Date.now() - 60 * 60_000).toISOString();
  const [{ count: byEmail }, { count: byIp }] = await Promise.all([
    admin.from('memora_email_codes').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', since),
    admin.from('memora_email_codes').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', hour),
  ]);
  if ((byEmail ?? 0) >= 3 || (byIp ?? 0) >= 15) return 'slow_down';
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await admin.from('memora_email_codes').update({ used_at: new Date().toISOString() }).eq('email', email).eq('purpose', purpose).is('used_at', null);
  const { error } = await admin.from('memora_email_codes').insert({
    email,
    purpose,
    code_hash: hashCode(email, purpose, code),
    ip_hash: ipHash,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
  });
  if (error) return 'failed';
  if (purpose === 'reset' && !accountExists) return 'sent';
  const ok = await sendMail(email, `${code} is your Memora code`, codeEmail(code, purpose));
  return ok ? 'sent' : 'failed';
}

export type CheckResult = 'ok' | 'wrong_code' | 'code_expired' | 'code_locked';

/** Checks a code. Wrong tries are counted (5 locks the code); a right code works once. */
export async function checkEmailCode(admin: SupabaseClient, email: string, purpose: EmailPurpose, code: string): Promise<CheckResult> {
  const { data: row } = await admin
    .from('memora_email_codes')
    .select('*')
    .eq('email', email)
    .eq('purpose', purpose)
    .is('used_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row || new Date(row.expires_at).getTime() < Date.now()) return 'code_expired';
  if (row.attempts >= MAX_TRIES) return 'code_locked';
  const given = Buffer.from(hashCode(email, purpose, String(code).replace(/\D/g, '')));
  const stored = Buffer.from(String(row.code_hash));
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
    const attempts = row.attempts + 1;
    await admin.from('memora_email_codes').update({ attempts, ...(attempts >= MAX_TRIES ? { used_at: new Date().toISOString() } : {}) }).eq('id', row.id);
    return attempts >= MAX_TRIES ? 'code_locked' : 'wrong_code';
  }
  const { data: claimed } = await admin.from('memora_email_codes').update({ used_at: new Date().toISOString() }).eq('id', row.id).is('used_at', null).select('id');
  return claimed?.length ? 'ok' : 'code_expired';
}

// ---- the ticket: proof that this browser just entered the right code ----

const sign = (payload: string) => createHmac('sha256', secret()).update(`pw-ticket:${payload}`).digest('base64url');

export function issueTicket(email: string, purpose: EmailPurpose): string {
  const payload = Buffer.from(JSON.stringify({ e: email, p: purpose, x: Date.now() + TICKET_MINUTES * 60_000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function readTicket(ticket: unknown): { email: string; purpose: EmailPurpose } | null {
  if (!secret() || typeof ticket !== 'string' || !ticket.includes('.')) return null;
  const [payload, sig] = ticket.split('.');
  const a = Buffer.from(sign(payload));
  const b = Buffer.from(String(sig));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const t = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { e: string; p: EmailPurpose; x: number };
    if (!t?.e || t.x < Date.now() || (t.p !== 'signup' && t.p !== 'reset')) return null;
    return { email: t.e, purpose: t.p };
  } catch {
    return null;
  }
}

/** Short list of passwords nobody should use; the rest is length. */
export function weakPassword(password: string, email: string): string | null {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (password.length > 72) return 'Use 72 characters or fewer.';
  const p = password.toLowerCase();
  const common = ['password', 'password1', '12345678', '123456789', '1234567890', 'qwerty123', '11111111', 'iloveyou', 'memora123', 'memorafunerals'];
  if (common.includes(p) || p === email.split('@')[0]) return 'Choose a stronger password: not a common word or your email name.';
  return null;
}
