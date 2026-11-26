import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { peopleComing, rsvpOpen, type FamilyEntry, type GuestEntryInput, type PublicWall } from '../guestbook';

// The guestbook lives in memora_guestbook, which only the service role can
// touch. Guests reach it by the memorial's public link; the family through
// their own (or their funeral home's) access to the memorial.

const ENTRY_COLUMNS = 'id,name,message,attending,party_size,hidden,created_at';
/** Enough for the biggest funerals; beyond it a memorial takes no more entries (a flood, not mourners). */
const MAX_ENTRIES = 3000;
const WALL_SIZE = 60;

type Row = { id: string; name: string; message: string; attending: boolean; party_size: number; hidden: boolean; created_at: string };
const toEntry = (r: Row): FamilyEntry => ({ id: r.id, name: r.name, message: r.message, attending: r.attending, partySize: r.party_size, hidden: r.hidden, createdAt: r.created_at });

type GuestCase = { id: string; messages: boolean; rsvp: boolean };

/** A public, live memorial and what its family has switched on. Null when it isn't public. */
async function publicCase(admin: SupabaseClient, slug: string): Promise<GuestCase | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const { data: c } = await admin.from('memora_cases').select('id,archive_at,guest_messages,guest_rsvp').eq('slug', slug).eq('status', 'PUBLISHED').maybeSingle();
  if (!c || (c.archive_at && new Date(c.archive_at).getTime() <= Date.now())) return null;
  const { data: stops } = await admin.from('memora_stops').select('event_date').eq('case_id', c.id);
  const open = rsvpOpen(((stops ?? []) as { event_date: string | null }[]).map((s) => ({ date: s.event_date ?? '' })));
  return { id: c.id, messages: c.guest_messages !== false, rsvp: c.guest_rsvp !== false && open };
}

async function allEntries(admin: SupabaseClient, caseId: string): Promise<FamilyEntry[]> {
  const { data } = await admin.from('memora_guestbook').select(ENTRY_COLUMNS).eq('case_id', caseId).order('created_at', { ascending: false }).limit(MAX_ENTRIES);
  return ((data ?? []) as Row[]).map(toEntry);
}

/** What any visitor sees: the newest messages and how many people are coming. */
export async function loadWall(admin: SupabaseClient, slug: string): Promise<PublicWall | null> {
  const c = await publicCase(admin, slug);
  if (!c) return null;
  const entries = await allEntries(admin, c.id);
  const messages = c.messages
    ? entries
        .filter((e) => !e.hidden && e.message)
        .slice(0, WALL_SIZE)
        .map(({ id, name, message, createdAt }) => ({ id, name, message, createdAt }))
    : [];
  return { messages, coming: peopleComing(entries), open: { messages: c.messages, rsvp: c.rsvp } };
}

export type AddResult = { ok: true; id: string } | { ok: false; status: number; error: string };

/** A guest writes in. The caller has validated the entry (validateEntry). */
export async function addEntry(admin: SupabaseClient, slug: string, entry: GuestEntryInput): Promise<AddResult> {
  const c = await publicCase(admin, slug);
  if (!c) return { ok: false, status: 404, error: 'This memorial isn’t taking messages.' };
  const message = c.messages ? entry.message : '';
  const attending = c.rsvp && entry.attending;
  if (!message && !attending) {
    return { ok: false, status: 409, error: c.messages ? 'Replies for the funeral have closed. You can still leave a message.' : 'The family isn’t taking messages here.' };
  }
  const { count } = await admin.from('memora_guestbook').select('id', { count: 'exact', head: true }).eq('case_id', c.id);
  if ((count ?? 0) >= MAX_ENTRIES) return { ok: false, status: 409, error: 'This memorial has more messages than it can hold.' };
  const { data, error } = await admin
    .from('memora_guestbook')
    .insert({ case_id: c.id, name: entry.name, message, attending, party_size: attending ? entry.partySize : 1 })
    .select('id')
    .single();
  if (error || !data) return { ok: false, status: 500, error: 'Could not save your message. Please try again.' };
  return { ok: true, id: data.id as string };
}

/** Everything the family sees, with their switches. */
export async function loadFamilyGuestbook(admin: SupabaseClient, caseId: string) {
  const [{ data: c }, entries] = await Promise.all([admin.from('memora_cases').select('guest_messages,guest_rsvp').eq('id', caseId).maybeSingle(), allEntries(admin, caseId)]);
  return { entries, coming: peopleComing(entries), replies: entries.filter((e) => e.attending).length, settings: { messages: c?.guest_messages !== false, rsvp: c?.guest_rsvp !== false } };
}

export async function setHidden(admin: SupabaseClient, caseId: string, entryId: string, hidden: boolean) {
  const { data } = await admin.from('memora_guestbook').update({ hidden }).eq('case_id', caseId).eq('id', entryId).select('id');
  return Boolean(data?.length);
}

export async function removeEntry(admin: SupabaseClient, caseId: string, entryId: string) {
  const { data } = await admin.from('memora_guestbook').delete().eq('case_id', caseId).eq('id', entryId).select('id');
  return Boolean(data?.length);
}

export async function setGuestSettings(admin: SupabaseClient, caseId: string, s: { messages?: boolean; rsvp?: boolean }) {
  const patch: Record<string, boolean> = {};
  if (typeof s.messages === 'boolean') patch.guest_messages = s.messages;
  if (typeof s.rsvp === 'boolean') patch.guest_rsvp = s.rsvp;
  if (Object.keys(patch).length) await admin.from('memora_cases').update(patch).eq('id', caseId);
}
