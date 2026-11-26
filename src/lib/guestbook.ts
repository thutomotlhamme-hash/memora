// The guestbook on a public memorial: messages of condolence for the family,
// and "I'll be there" so the family knows how many people to expect. Pure, so
// the rules are tested; the server applies them in lib/server/guestbook.ts.

import { localDateKey, type Stop } from './memorial.ts';

export const MESSAGE_MAX = 800;
export const NAME_MAX = 80;
export const PARTY_MAX = 20;

export type GuestEntryInput = { name: string; message: string; attending: boolean; partySize: number };
/** What any visitor sees: the message, never who is coming. */
export type PublicMessage = { id: string; name: string; message: string; createdAt: string };
export type PublicWall = { messages: PublicMessage[]; coming: number; open: { messages: boolean; rsvp: boolean } };
/** What the family sees: every entry, hidden ones too. */
export type FamilyEntry = PublicMessage & { attending: boolean; partySize: number; hidden: boolean };

// Spam brake: messages here are for words, not links.
const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|co\.za|za|io|xyz|info|biz|ru|top|link|click)\b)/i;

const clean = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);

export function validateEntry(body: unknown, rsvpOpen = true): { ok: true; entry: GuestEntryInput } | { ok: false; errors: Record<string, string> } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const name = clean(b.name, NAME_MAX + 1).replace(/\n/g, ' ');
  const message = clean(b.message, MESSAGE_MAX + 1);
  const attending = rsvpOpen && b.attending === true;
  const size = Math.round(Number(b.partySize));
  const partySize = attending ? Math.min(PARTY_MAX, Math.max(1, Number.isFinite(size) ? size : 1)) : 1;
  const errors: Record<string, string> = {};
  if (!name) errors.name = 'Please add your name, so the family knows who wrote.';
  else if (name.length > NAME_MAX) errors.name = `Please keep your name under ${NAME_MAX} characters.`;
  if (message.length > MESSAGE_MAX) errors.message = `Please keep your message under ${MESSAGE_MAX} characters.`;
  else if (LINK.test(message) || LINK.test(name)) errors.message = 'Links can’t be posted here. Please write your message in words.';
  else if (!message && !attending) errors.message = b.attending === true ? 'Replies for the funeral have closed. You can still leave a message.' : 'Please write a message, or say you’ll be there.';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, entry: { name, message, attending, partySize } };
}

/** Saying "I'll be there" stays open until the last day of the funeral has passed. */
export function rsvpOpen(journey: Pick<Stop, 'date'>[], now = new Date()): boolean {
  const dates = journey.map((s) => s.date).filter(Boolean).sort();
  if (!dates.length) return true;
  return dates[dates.length - 1] >= localDateKey(now);
}

/** How many people are coming, from the replies. */
export const peopleComing = (entries: { attending: boolean; partySize: number }[]) => entries.reduce((n, e) => n + (e.attending ? e.partySize : 0), 0);

/** The catering list as a spreadsheet the family can open or forward. */
export function attendeesCsv(entries: FamilyEntry[]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    // A name starting with = + - @ would run as a formula in Excel.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const rows = entries.filter((e) => e.attending).map((e) => [e.name, e.partySize, e.message.replace(/\n/g, ' ')].map(cell).join(','));
  return ['Name,People,Message', ...rows].join('\n');
}

/** "3 hours ago", "Yesterday", "12 Nov". */
export function whenWritten(iso: string, now = new Date()): string {
  const t = new Date(iso).getTime();
  const mins = Math.round((now.getTime() - t) / 60_000);
  if (!Number.isFinite(mins)) return '';
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24 && localDateKey(new Date(t)) === localDateKey(now)) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (localDateKey(new Date(t)) === localDateKey(yesterday)) return 'Yesterday';
  return new Date(t).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
}
