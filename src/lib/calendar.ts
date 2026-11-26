// "Add to calendar" for the funeral: one calendar file with every stop (iPhone,
// Outlook, most Android calendars), and a Google Calendar link for the main
// service. Pure, so the format is tested.

import type { Stop } from './memorial.ts';

/** South Africa keeps one offset all year, so a local time converts to UTC by taking off two hours. */
const SA_OFFSET_HOURS = 2;
/** With no end time and nothing after it that day, a stop is taken to last this long. */
const DEFAULT_HOURS = 2;

type Timed = Pick<Stop, 'id' | 'title' | 'date' | 'time' | 'departTime' | 'address' | 'landmark'>;

const toMinutes = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** 20261128T070000Z for 09:00 on 28 November, South African time. */
export function utcStamp(date: string, minutes: number): string {
  const [y, mo, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, 0, minutes - SA_OFFSET_HOURS * 60));
  return t.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
}

/** When each stop starts and ends: its own end time, else when the next stop that day starts, else two hours. */
export function stopTimes(journey: Timed[]): { stop: Timed; start: string; end: string }[] {
  const timed = journey.filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date) && toMinutes(s.time) != null);
  return timed.map((s, i) => {
    const start = toMinutes(s.time)!;
    const next = timed.slice(i + 1).find((n) => n.date === s.date);
    const until = toMinutes(s.departTime) ?? (next ? toMinutes(next.time) : null);
    const end = until != null && until > start ? until : start + DEFAULT_HOURS * 60;
    return { stop: s, start: utcStamp(s.date, start), end: utcStamp(s.date, end) };
  });
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/[;,]/g, (m) => `\\${m}`).replace(/\r?\n/g, '\\n');

/** Long lines are folded at 75 bytes, as calendar files require. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 75) {
    let cut = 74;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

const dayName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** The calendar file: one event per timed stop, each with a reminder the evening before. */
export function funeralIcs(journey: Timed[], name: string, url: string, stamp: Date): string {
  const z = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const slug = url.split('/').filter(Boolean).pop() || 'memorial';
  const events = stopTimes(journey).flatMap(({ stop, start, end }) => [
    'BEGIN:VEVENT',
    `UID:${slug}-${stop.id}@memora`,
    `DTSTAMP:${z}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${esc(`${stop.title} · ${name}`)}`,
    ...(stop.address ? [`LOCATION:${esc(stop.address)}`] : []),
    `DESCRIPTION:${esc([stop.landmark ? `Entrance: ${stop.landmark}` : '', `Directions, programme and updates on the day: ${url}`].filter(Boolean).join('\n'))}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT12H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(`${stop.title} for ${name}: ${dayName(stop.date)} at ${stop.time}`)}`,
    'END:VALARM',
    'END:VEVENT',
  ]);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Memora//Funeral//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...events, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

/** The stop most guests come for: the funeral service, else the first stop. */
export function mainStop<T extends Timed & { type?: string }>(journey: T[]): T | null {
  const timed = journey.filter((s) => s.date && toMinutes(s.time) != null);
  return timed.find((s) => s.type === 'church' || s.type === 'hall') ?? timed.find((s) => s.type !== 'vigil') ?? timed[0] ?? null;
}

/** Google Calendar's "add this event" page, for one stop. */
export function googleCalendarUrl(journey: Timed[], stop: Timed, name: string, url: string): string {
  const t = stopTimes(journey).find((x) => x.stop.id === stop.id);
  if (!t) return '';
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${stop.title} · ${name}`,
    dates: `${t.start}/${t.end}`,
    details: `Directions, programme and updates on the day: ${url}`,
    location: stop.address,
    ctz: 'Africa/Johannesburg',
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
