// Live Funeral Mode. Time-aware only (never GPS): compares the guest's local
// clock against the journey stop times and, for a formal programme, the order-of-
// service times already stored on the memorial. The one public /m/<slug> page is
// therefore also the funeral-day guide, without a second URL or QR.

import { localDateKey, partOf, type Draft, type ProgrammeItem, type ProgrammePart, type Stop } from './memorial.ts';

export type LivePhase =
  | { phase: 'none' }
  | { phase: 'upcoming'; daysUntil: number; date: string }
  | { phase: 'between'; date: string }
  | { phase: 'before_start'; nextStop: Stop }
  | { phase: 'at_stop'; currentStop: Stop; nextStop: Stop | null }
  | { phase: 'in_transit'; currentStop: Stop; nextStop: Stop }
  | { phase: 'concluded_today'; currentStop: Stop }
  | { phase: 'concluded' };

export function timeToMinutes(value: string | null | undefined): number | null {
  const m = String(value ?? '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** With no end time, the day's last gathering (a reception) is taken to last this long. A night vigil or an after-tears runs until midnight. */
export const LAST_STOP_HOURS = 3;

function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((new Date(`${toKey}T00:00:00`).getTime() - new Date(`${fromKey}T00:00:00`).getTime()) / 86_400_000);
}

export function liveFuneralState(journey: Stop[], now = new Date()): LivePhase {
  if (!journey.length) return { phase: 'none' };
  const today = localDateKey(now);
  const dates = journey.map((s) => s.date).filter(Boolean).sort();
  if (!dates.length) return { phase: 'none' };
  const earliest = dates[0];
  const latest = dates[dates.length - 1];
  const todays = journey
    .filter((s) => s.date === today)
    .sort((a, b) => (timeToMinutes(a.time) ?? 0) - (timeToMinutes(b.time) ?? 0));

  if (!todays.length) {
    if (today < earliest) return { phase: 'upcoming', daysUntil: daysBetween(today, earliest), date: earliest };
    if (today > latest) return { phase: 'concluded' };
    const next = dates.find((d) => d > today) ?? latest;
    return { phase: 'between', date: next };
  }

  const minutes = now.getHours() * 60 + now.getMinutes();
  let currentStop: Stop | null = null;
  let nextStop: Stop | null = null;
  for (const stop of todays) {
    const start = timeToMinutes(stop.time);
    if (start != null && start <= minutes) currentStop = stop;
    else {
      nextStop = stop;
      break;
    }
  }
  if (!currentStop && !nextStop) return { phase: 'none' };
  if (!currentStop) return { phase: 'before_start', nextStop: nextStop! };
  const depart = timeToMinutes(currentStop.departTime);
  if (!nextStop) {
    // The last gathering of the day is still happening until it ends.
    const ends = depart ?? (currentStop.type === 'vigil' || currentStop.type === 'aftertears' ? 24 * 60 : (timeToMinutes(currentStop.time) ?? 0) + LAST_STOP_HOURS * 60);
    return minutes < ends ? { phase: 'at_stop', currentStop, nextStop: null } : { phase: 'concluded_today', currentStop };
  }
  if (depart != null && depart <= minutes) return { phase: 'in_transit', currentStop, nextStop };
  return { phase: 'at_stop', currentStop, nextStop };
}

/**
 * The vigil and the funeral day each run on their own: the coordinator starts
 * and finishes one, then the other. Finishing leaves this marker as the live key.
 */
export type RunDay = 'vigil' | 'day';
export const endedKey = (day: RunDay) => `ended:${day}`;
/** The coordinator ended the whole funeral: guests are pointed to the refreshments and the after-tears. */
export const FUNERAL_ENDED = 'ended:funeral';
/** No one is running the programme by hand: each item shows as happening now at its planned time. */
export const AUTO_RUN = 'auto';
/** Still auto-running, but the MC tapped Next to start this item: the programme is at least here, and any hold before it is over. */
export const autoFrom = (itemId: string) => `${AUTO_RUN}@${itemId}`;
export const isAutoKey = (liveKey: string | null | undefined) => !liveKey || liveKey === AUTO_RUN || liveKey.startsWith(`${AUTO_RUN}@`);
/** A held item lets go by itself this long after the next item was due, in case nobody taps Next. */
export const HOLD_MAX_MINUTES = 60;
export function endedDay(liveKey: string | null | undefined): RunDay | null {
  return liveKey === 'ended:vigil' ? 'vigil' : liveKey === 'ended:day' || liveKey === FUNERAL_ENDED ? 'day' : null;
}
export const dayOfPart = (part: ProgrammePart): RunDay => (part === 'vigil' ? 'vigil' : 'day');

/**
 * What's happening in the service. When the funeral-day coordinator has marked
 * an item as started (liveKey), that wins over the clock: current is that item
 * and next is the one after it in the running order.
 */
export function liveProgrammeState(
  programme: Draft['programme'],
  now = new Date(),
  liveKey?: string | null,
  /** Which parts are happening today: the vigil evening, or the service day (service + graveside). */
  parts: ProgrammePart[] = ['service', 'graveside'],
): { current: ProgrammeItem | null; next: ProgrammeItem | null; holding?: boolean } | null {
  if (programme.mode !== 'formal') return null;
  const items = programme.items.filter((i) => parts.includes(partOf(i)));
  const ended = endedDay(liveKey);
  if (ended && parts.some((p) => dayOfPart(p) === ended)) return null;
  if (liveKey) {
    const i = items.findIndex((item) => item.id === liveKey);
    if (i >= 0) return { current: items[i], next: items[i + 1] ?? null };
  }
  // Items carry a time of day only, so the vigil (the evening before) never counts on the service day.
  const timed = items.filter((i) => timeToMinutes(i.time) != null);
  if (!timed.length) return null;
  const minutes = now.getHours() * 60 + now.getMinutes();
  const at = (k: number) => timeToMinutes(timed[k].time) ?? 0;
  let ci = -1;
  while (ci + 1 < timed.length && at(ci + 1) <= minutes) ci++;
  // The MC moved the auto-run on to this item: it's started, and holds before it are over.
  const from = liveKey?.startsWith(`${AUTO_RUN}@`) ? timed.findIndex((i) => i.id === liveKey.slice(AUTO_RUN.length + 1)) : -1;
  let holding = false;
  for (let k = Math.max(from, 0); k < ci; k++) {
    if (timed[k].hold && minutes < at(k + 1) + HOLD_MAX_MINUTES) {
      ci = k;
      holding = true;
      break;
    }
  }
  if (from > ci) {
    ci = from;
    holding = false;
  }
  const current = ci >= 0 ? timed[ci] : null;
  const next = timed[ci + 1] ?? null;
  return current || next ? { current, next, ...(holding ? { holding } : {}) } : null;
}
