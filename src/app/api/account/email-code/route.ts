import { getAdminSupabase } from '@/lib/supabase/admin';
import { fail, json, sameOrigin } from '@/lib/server/http';
import { normaliseEmail, sendEmailCode, type EmailPurpose } from '@/lib/server/email-codes';

/** Emails a 6-digit code: to create an account, or to choose a new password. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail('Cross-site request refused.', 403);
  const admin = getAdminSupabase();
  if (!admin) return fail('Accounts aren’t switched on yet. Please try again soon.', 503);
  const body = (await request.json().catch(() => null)) as { email?: string; purpose?: string } | null;
  const email = normaliseEmail(body?.email);
  if (!email) return fail('Enter a valid email address.', 400, { code: 'invalid_email' });
  const purpose: EmailPurpose = body?.purpose === 'reset' ? 'reset' : 'signup';
  const ip = request.headers.get('x-nf-client-connection-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const { data } = await admin.rpc('memora_find_account', { p_email: email });
  const exists = Boolean((Array.isArray(data) ? data[0] : data)?.id);
  const r = await sendEmailCode(admin, email, purpose, ip, exists);
  if (r === 'slow_down') return fail('You’ve asked for a few codes. Wait 15 minutes, then try again.', 429, { code: r });
  if (r === 'email_off') return fail('Email isn’t switched on yet. Please WhatsApp us and we’ll help.', 503, { code: r });
  if (r === 'failed') return fail('We couldn’t send the email. Try again in a minute.', 502, { code: r });
  return json({ ok: true });
}
