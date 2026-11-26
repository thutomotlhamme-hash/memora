import { readiness, slugify } from '@/lib/memorial';
import { canIn } from '@/lib/rbac';
import { getAccess } from '@/lib/server/access';
import { caseOrg, publishCase } from '@/lib/server/org-cases';
import { getAdminSupabase } from '@/lib/supabase/admin';
import { paymentsOn } from '@/lib/config';
import { FREE_FUNERALS, archiveDate } from '@/lib/plans';
import { isCasePaid, loadOwnedCase } from '@/lib/server/cases';
import { requireOwner } from '@/lib/server/guard';
import { fail, json } from '@/lib/server/http';
import { refreshPublicPages } from '@/lib/server/public-cache';
import { needsConfirming } from '@/lib/server/verify';

type Ctx = { params: Promise<{ id: string }> };

/**
 * DRAFT → PUBLISHED. The only way a memorial becomes public: the owner asks, the
 * server re-checks completeness from the database (not the browser) and requires
 * a confirmed payment, then writes the trusted fields with the service role.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const auth = await requireOwner(request);
  if (auth instanceof Response) return auth;
  const { supabase, user } = auth;

  const admin = getAdminSupabase();
  if (!admin) return fail('Publishing is not configured on this deployment yet.', 503);

  // A memorial goes out under someone's name: first they show the number is theirs.
  if (await needsConfirming(admin, user.id)) return fail('Confirm your cellphone number first. It takes a minute: we send you a code.', 403, { code: 'CONFIRM_PHONE' });

  // A funeral home's memorial: that branch's arrangers and manager (or the home's
  // owners) publish it, and it is billed to the home, not the family.
  const org = await caseOrg(admin, id);
  if (org) {
    const access = await getAccess();
    if (!canIn(access?.principal ?? null, 'org.memorials.publish', org.orgId, org.branchId)) return fail('Only the funeral home’s staff for this branch can publish this memorial.', 403);
    if (org.status === 'disabled') return fail('This funeral home’s Memora is switched off. Contact Memora.', 403);
    // In trial a home has its free funerals; after those, its owner chooses a plan (from the dashboard, in a minute).
    if (org.status === 'trial') {
      const [{ count }, { data: cur }] = await Promise.all([
        admin.from('memora_org_usage').select('case_id', { count: 'exact', head: true }).eq('org_id', org.orgId),
        admin.from('memora_cases').select('status').eq('id', id).maybeSingle(),
      ]);
      if (cur?.status === 'DRAFT' && (count ?? 0) >= FREE_FUNERALS) {
        const owner = access?.principal.orgRoles.get(org.orgId)?.has('org_owner');
        return fail(
          owner
            ? `You’ve used your ${FREE_FUNERALS} free funerals. Choose a plan under Plan & billing to keep publishing; it takes a minute.`
            : `Your funeral home has used its ${FREE_FUNERALS} free funerals. Ask your owner to choose a plan under Plan & billing, then publish.`,
          402,
          { code: 'CHOOSE_PLAN', href: `/pro/dashboard?home=${org.orgId}&tab=billing` },
        );
      }
    }
    const out = await publishCase(admin, id, user.id, { org: org.orgId, billed_to: 'funeral_home' });
    return out.ok ? json({ meta: out.meta }) : fail(out.error, out.status);
  }

  const loaded = await loadOwnedCase(supabase, id);
  if (!loaded) return fail('Memorial not found.', 404);
  const { draft, meta } = loaded;

  if (meta.status === 'PUBLISHED') return json({ meta });
  if (meta.status !== 'DRAFT') return fail('This memorial cannot be published.', 409);
  const r = readiness(draft);
  if (!r.complete) return fail(r.missing[0] ?? 'The memorial is not complete yet.', 409);
  // Launch mode (payments off): publishing is free.
  const paid = await isCasePaid(admin, id);
  if (paymentsOn && !paid) return fail('Payment has not been confirmed yet.', 402);

  const now = new Date();
  const base = slugify(`${draft.person.firstName}-${draft.person.lastName}`) || 'memorial';
  const slug = `${base}-${id.replaceAll('-', '').slice(0, 6)}`;
  const archiveAt = archiveDate(now);

  const { data: updated, error } = await admin
    .from('memora_cases')
    .update({ status: 'PUBLISHED', slug, published_at: now.toISOString(), archive_at: archiveAt, updated_at: now.toISOString() })
    .eq('id', id)
    .eq('status', 'DRAFT')
    .select('id,status,slug,published_at,archive_at,updated_at')
    .maybeSingle();
  if (error || !updated) return fail('Could not publish the memorial.', 500);
  refreshPublicPages();

  await admin.from('memora_activity_log').insert({ case_id: id, actor_user_id: user.id, action: 'CASE_PUBLISHED', metadata: { slug, archive_at: archiveAt, free_launch: !paid } });

  return json({
    meta: {
      id,
      status: updated.status,
      slug: updated.slug,
      publishedAt: updated.published_at,
      archiveAt: updated.archive_at,
      paid,
      updatedAt: updated.updated_at,
    },
  });
}
