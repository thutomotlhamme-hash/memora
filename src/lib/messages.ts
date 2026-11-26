// Ready-made WhatsApp messages for the family: the funeral notice, a reminder
// the day before, and a thank-you afterwards. Plain words they can change
// before sending. Pure, so the wording is tested.

import { displayName, stopLabel, type Draft, type Stop } from './memorial.ts';

export type MessageKind = 'notice' | 'reminder' | 'thanks';

const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

const place = (s: Pick<Stop, 'title' | 'address'>) => [s.title, s.address].filter(Boolean).join(', ');

/** The stops, in order, one line each: "Saturday 28 November, 09:00: Funeral service, St Mary's, Orlando". */
function stopLines(journey: Stop[], onlyDate?: string): string[] {
  return journey
    .filter((s) => s.date && (!onlyDate || s.date === onlyDate))
    .map((s) => `${onlyDate ? '' : `${day(s.date)}, `}${s.time ? `${s.time}: ` : ''}${place(s) || stopLabel(s.type)}`);
}

/** The day most guests come for: the funeral service's day, else the first day. */
function funeralDay(journey: Stop[]): string {
  const main = journey.find((s) => s.type === 'church' || s.type === 'hall' || s.type === 'cemetery' || s.type === 'crematorium') ?? journey.find((s) => s.type !== 'vigil') ?? journey[0];
  return main?.date ?? '';
}

export function readyMessage(kind: MessageKind, draft: Pick<Draft, 'person' | 'journey'>, url: string): string {
  const name = displayName(draft.person, 'our loved one');
  const journey = [...draft.journey].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  if (kind === 'notice') {
    const lines = stopLines(journey);
    return [
      `It is with great sadness that the family announces the passing of ${name}.`,
      lines.length ? `\nFuneral arrangements:\n${lines.map((l) => `• ${l}`).join('\n')}` : '',
      `\nDirections, the programme and updates on the day are here:\n${url}`,
      '\nPlease share this with anyone who knew them.',
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (kind === 'reminder') {
    const date = funeralDay(journey);
    const lines = date ? stopLines(journey, date) : [];
    return [
      `A reminder: the funeral of ${name} is tomorrow${date ? `, ${day(date)}` : ''}.`,
      lines.length ? `\n${lines.map((l) => `• ${l}`).join('\n')}` : '',
      `\nThe memorial has directions to each place and shows the programme as it happens:\n${url}`,
    ]
      .filter(Boolean)
      .join('\n');
  }
  return [
    `The family of ${name} thanks each of you who prayed with us, visited, called, cooked, sent messages and stood with us to say goodbye.`,
    '\nYour kindness carried us. We will not forget it.',
    `\nThe memorial, with the messages so many of you left, stays online here:\n${url}`,
  ].join('\n');
}

export const MESSAGE_TITLES: Record<MessageKind, { title: string; when: string }> = {
  notice: { title: 'Notice', when: 'Send it now, to family, friends, church and work groups.' },
  reminder: { title: 'Day before', when: 'Send it the evening before the funeral.' },
  thanks: { title: 'Thank you', when: 'Send it after the funeral.' },
};

/** Which message fits today: the notice until the day before, the reminder that day, the thank-you after the funeral. */
export function messageForToday(journey: Pick<Stop, 'date' | 'type'>[], today: string): MessageKind {
  const dates = journey.map((s) => s.date).filter(Boolean).sort();
  if (!dates.length) return 'notice';
  const main = funeralDay(journey as Stop[]);
  const before = new Date(`${main}T12:00:00Z`);
  before.setUTCDate(before.getUTCDate() - 1);
  if (today > dates[dates.length - 1]) return 'thanks';
  if (today === before.toISOString().slice(0, 10)) return 'reminder';
  return today >= main ? 'reminder' : 'notice';
}

export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
