import { validateEntry } from '@/lib/guestbook';
import { getAdminSupabase } from '@/lib/supabase/admin';
import { addEntry, loadWall } from '@/lib/server/guestbook';
import { fail, json, sameOrigin } from '@/lib/server/http';
import { tooManyFrom } from '@/lib/server/verify';

type Ctx = { params: Promise<{ slug: string }> };

/** The messages on a public memorial and how many are coming. Cached at the edge for a few seconds. */
export async function GET(_request: Request, { params }: Ctx) {
  const admin = getAdminSupabase();
  if (!admin) return fail('Not configured.', 503);
  const wall = await loadWall(admin, (await params).slug);
  if (!wall) return fail('Not found.', 404);
  return new Response(JSON.stringify(wall), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Netlify-CDN-Cache-Control': 'public, s-maxage=10, stale-while-revalidate=30',
    },
  });
}

/** A guest leaves a message, says they'll be there, or both. No account needed. */
export async function POST(request: Request, { params }: Ctx) {
  if (!sameOrigin(request)) return fail('Cross-site request refused.', 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || body.website) return fail('Invalid request.', 400); // `website` is a honeypot field bots fill in
  const v = validateEntry(body);
  if (!v.ok) return fail('Please check the highlighted fields.', 400, { errors: v.errors });
  // A whole church can share one Wi-Fi or mobile-network address, so the brake is generous.
  if (tooManyFrom(request, 60, 'guestbook')) return fail('That’s a lot of messages from one connection. Please wait a while.', 429);
  const admin = getAdminSupabase();
  if (!admin) return fail('Messages aren’t switched on yet.', 503);
  const r = await addEntry(admin, (await params).slug, v.entry);
  if (!r.ok) return fail(r.error, r.status);
  return json({ id: r.id }, 201);
}
