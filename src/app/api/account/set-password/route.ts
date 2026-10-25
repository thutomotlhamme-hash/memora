import { getAdminSupabase } from '@/lib/supabase/admin';
import { fail, json, sameOrigin } from '@/lib/server/http';
import { readTicket, weakPassword } from '@/lib/server/email-codes';

/**
 * After a correct emailed code: creates the account with this password, or (if
 * the email already has one) sets the new password. Then the browser signs in
 * with the email and password as usual.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail('Cross-site request refused.', 403);
  const admin = getAdminSupabase();
  if (!admin) return fail('Accounts aren’t switched on yet.', 503);
  const body = (await request.json().catch(() => null)) as { ticket?: string; password?: string; name?: string } | null;
  const t = readTicket(body?.ticket);
  if (!t) return fail('That took too long. Ask for a new code and try again.', 400, { code: 'reverify' });
  const password = String(body?.password ?? '');
  const weak = weakPassword(password, t.email);
  if (weak) return fail(weak, 400, { code: 'weak_password' });
  const name = String(body?.name ?? '').trim().slice(0, 120);

  const { data } = await admin.rpc('memora_find_account', { p_email: t.email });
  const existing = (Array.isArray(data) ? data[0] : data) as { id?: string } | null;
  if (existing?.id) {
    const { data: u } = await admin.auth.admin.getUserById(existing.id);
    if (u?.user?.banned_until && new Date(u.user.banned_until).getTime() > Date.now()) return fail('This account is switched off. Please WhatsApp us.', 403);
    const { error } = await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
    if (error) return fail('We couldn’t save the password. Please try again.', 500);
    await admin.from('memora_activity_log').insert({ actor_user_id: existing.id, action: 'PASSWORD_RESET_BY_EMAIL_CODE', metadata: {} });
    return json({ ok: true, email: t.email, created: false });
  }
  if (t.purpose === 'reset') return fail('There’s no account for that email yet. Create one instead.', 404, { code: 'no_account' });
  const { error } = await admin.auth.admin.createUser({ email: t.email, password, email_confirm: true, user_metadata: { full_name: name, signup: 'email_code' } });
  if (error) {
    if (/password/i.test(error.message)) return fail('Choose a stronger password: at least 8 characters, not a common word.', 400, { code: 'weak_password' });
    return fail('We couldn’t create the account just now. Please try again.', 500);
  }
  await admin.from('memora_activity_log').insert({ action: 'ACCOUNT_CREATED_EMAIL', metadata: {} });
  return json({ ok: true, email: t.email, created: true }, 201);
}
