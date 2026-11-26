import assert from 'node:assert/strict';
import { test } from 'node:test';
import { funeralIcs, googleCalendarUrl, mainStop, stopTimes, utcStamp } from '../src/lib/calendar.ts';

const stop = (id: string, type: string, title: string, date: string, time: string, departTime = '', address = '') => ({ id, type, title, date, time, departTime, address, landmark: '' });
const journey = [
  stop('v', 'vigil', 'Night vigil', '2026-11-27', '18:00', '', '12 Protea Road, Soweto'),
  stop('c', 'church', 'Funeral service', '2026-11-28', '09:00', '11:00', 'St Mary’s, Orlando'),
  stop('g', 'cemetery', 'Burial', '2026-11-28', '11:45', '', 'Avalon Cemetery'),
  stop('r', 'reception', 'Refreshments', '2026-11-28', '13:00'),
  stop('x', 'other', 'No time yet', '2026-11-28', ''),
];

test('South African times become UTC, two hours earlier', () => {
  assert.equal(utcStamp('2026-11-28', 9 * 60), '20261128T070000Z');
  // Just after midnight in South Africa is still the evening before in UTC.
  assert.equal(utcStamp('2026-11-28', 60), '20261127T230000Z');
});

test('each stop ends at its own end time, the next stop that day, or two hours later', () => {
  const t = stopTimes(journey);
  assert.equal(t.length, 4, 'a stop without a time is left out');
  assert.deepEqual(t.map((x) => [x.stop.id, x.start, x.end]), [
    ['v', '20261127T160000Z', '20261127T180000Z'],
    ['c', '20261128T070000Z', '20261128T090000Z'],
    ['g', '20261128T094500Z', '20261128T110000Z'],
    ['r', '20261128T110000Z', '20261128T130000Z'],
  ]);
});

test('the calendar file has one event per stop with a reminder, and escapes text', () => {
  const ics = funeralIcs([...journey.slice(0, 2), { ...journey[2], title: 'Burial; family only, please' }], 'Thandi Khumalo', 'https://memora.example/m/thandi-khumalo', new Date('2026-11-26T10:00:00Z'));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);
  assert.equal((ics.match(/TRIGGER:-PT12H/g) ?? []).length, 3);
  assert.ok(ics.includes('SUMMARY:Burial\\; family only\\, please · Thandi Khumalo'));
  assert.ok(ics.includes('DESCRIPTION:Night vigil for Thandi Khumalo: Friday\\, 27 November at 18:00') || ics.includes('DESCRIPTION:Night vigil for Thandi Khumalo: Friday 27 November at 18:00'), 'the reminder names the day');
  assert.match(ics, /UID:thandi-khumalo-c@memora/);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});

test('Google Calendar opens on the funeral service, not the vigil', () => {
  const main = mainStop(journey)!;
  assert.equal(main.id, 'c');
  const url = new URL(googleCalendarUrl(journey, main, 'Thandi Khumalo', 'https://memora.example/m/t'));
  assert.equal(url.searchParams.get('dates'), '20261128T070000Z/20261128T090000Z');
  assert.equal(url.searchParams.get('location'), 'St Mary’s, Orlando');
  assert.equal(mainStop([journey[0]])!.id, 'v');
  assert.equal(mainStop([]), null);
});
