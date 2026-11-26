import { canIn } from '@/lib/rbac';
import { getAdminSupabase } from '@/lib/supabase/admin';
import { getAccess } from '@/lib/server/access';
import { requireOwner } from '@/lib/server/guard';
import { loadFamilyGuestbook, removeEntry, setGuestSettings, setHidden } from '@/lib/server/guestbook';
import { fail, json } from '@/lib/server/http';
import { caseOrg } from '@/lib/server/org-cases';

type Ctx = { params: Promise<{ id: string }> };

/** The family (or the funeral home's staff who edit it) may read and tidy its guestbook. */
async function allowed(request: Request, id: string) {
  const auth = await requireOwner(request);
  if (auth instanceof Response) return auth;
  const admin = getAdminSupabase();
  if (!admin) return fail('Not configured.', 503);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Memorial not found.', 404);
  // RLS: the owner (and the home's editors) can see their memorial.
  const { data: owned } = await auth.supabase.from('memora_cases').select('id').eq('id', id).maybeSingle();
  if (!owned) {
    const org = await caseOrg(admin, id);
    const access = org ? await getAccess() : null;
    if (!org || org.status === 'disabled' || !canIn(access?.principal ?? null, 'org.memorials.edit', org.orgId, org.branchId)) return fail('Memorial not found.', 404);
  }
  return admin;
}

export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  const admin = await allowed(request, id);
  if (admin instanceof Response) return admin;
  return json(await loadFamilyGuestbook(admin, id));
}

/** {entryId, hidden} hides or shows a message; {settings: {messages, rsvp}} switches parts on or off. */
export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const admin = await allowed(request, id);
  if (admin instanceof Response) return admin;
  const body = (await request.json().catch(() => null)) as { entryId?: string; hidden?: boolean; settings?: { messages?: boolean; rsvp?: boolean } } | null;
  if (body?.settings) {
    await setGuestSettings(admin, id, body.settings);
    return json(await loadFamilyGuestbook(admin, id));
  }
  if (!body?.entryId || typeof body.hidden !== 'boolean') return fail('Nothing to change.', 400);
  if (!(await setHidden(admin, id, body.entryId, body.hidden))) return fail('Message not found.', 404);
  return json({ ok: true });
}

export async function DELETE(request: Request, { params }: Ctx) {
  const { id } = await params;
  const admin = await allowed(request, id);
  if (admin instanceof Response) return admin;
  const entryId = new URL(request.url).searchParams.get('entry') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(entryId) || !(await removeEntry(admin, id, entryId))) return fail('Message not found.', 404);
  return json({ ok: true });
}
