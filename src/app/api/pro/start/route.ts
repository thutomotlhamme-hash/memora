import { getAccess } from '@/lib/server/access';
import { requireOwner } from '@/lib/server/guard';
import { fail, json } from '@/lib/server/http';
import { checkHomeDetails, setUpHome } from '@/lib/server/invites';
import { tooManyFrom } from '@/lib/server/verify';
import { getAdminSupabase } from '@/lib/supabase/admin';

/** A funeral home signs itself up from the Pro page: no link needed. It starts with its free funerals. */
export async function POST(request: Request) {
  const auth = await requireOwner(request);
  if (auth instanceof Response) return auth;
  const admin = getAdminSupabase();
  if (!admin) return fail('Sign-up isn’t switched on yet. Please try again soon.', 503);
  const details = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!details || details.website) return fail('Invalid request.', 400); // `website` is a honeypot field bots fill in
  const checked = checkHomeDetails(details);
  if (!checked.ok) return fail(checked.error, checked.status);
  // One home per person this way: someone who already owns one goes to it.
  const access = await getAccess();
  const owned = [...(access?.principal.orgRoles.entries() ?? [])].find(([, roles]) => roles.has('org_owner'));
  if (owned) return json({ redirect: `/pro/dashboard?home=${owned[0]}` });
  if (tooManyFrom(request, 5, 'pro-start')) return fail('Too many sign-ups from this connection. Please wait a while, or WhatsApp Memora.', 429);
  const made = await setUpHome(admin, auth.user, details, 'payg', 'self');
  return made.ok ? json({ redirect: made.redirect }) : fail(made.error, made.status);
}
