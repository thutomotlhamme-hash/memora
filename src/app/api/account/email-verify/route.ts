import { getAdminSupabase } from '@/lib/supabase/admin';
import { fail, json, sameOrigin } from '@/lib/server/http';
import { checkEmailCode, issueTicket, normaliseEmail, type EmailPurpose } from '@/lib/server/email-codes';

const MESSAGES = {
  wrong_code: 'That code isn’t right. Check the latest email.',
  code_expired: 'That code has expired. Send a new one.',
  code_locked: 'Too many wrong tries. Send a new code.',
} as const;

/** Checks the emailed code and hands back a 30-minute ticket to choose a password. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail('Cross-site request refused.', 403);
  const admin = getAdminSupabase();
  if (!admin) return fail('Accounts aren’t switched on yet.', 503);
  const body = (await request.json().catch(() => null)) as { email?: string; code?: string; purpose?: string } | null;
  const email = normaliseEmail(body?.email);
  if (!email) return fail('Enter a valid email address.', 400, { code: 'invalid_email' });
  const purpose: EmailPurpose = body?.purpose === 'reset' ? 'reset' : 'signup';
  const r = await checkEmailCode(admin, email, purpose, String(body?.code ?? ''));
  if (r !== 'ok') return fail(MESSAGES[r], 400, { code: r });
  return json({ ok: true, ticket: issueTicket(email, purpose) });
}
