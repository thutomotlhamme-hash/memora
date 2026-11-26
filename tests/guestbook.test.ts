import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attendeesCsv, peopleComing, rsvpOpen, validateEntry, whenWritten } from '../src/lib/guestbook.ts';

test('a guest needs a name, and a message or a reply', () => {
  assert.equal(validateEntry({ name: '', message: 'Rest well' }).ok, false);
  assert.equal(validateEntry({ name: 'Lerato', message: '   ' }).ok, false);
  const m = validateEntry({ name: '  Lerato  M ', message: 'Rest well,\n\n\n\nMama' });
  assert.ok(m.ok);
  assert.equal(m.ok && m.entry.name, 'Lerato M');
  assert.equal(m.ok && m.entry.message, 'Rest well,\n\nMama');
  const r = validateEntry({ name: 'Sipho', attending: true, partySize: 4 });
  assert.ok(r.ok && r.entry.attending && r.entry.partySize === 4 && r.entry.message === '');
});

test('the party size stays between 1 and 20, and only counts when coming', () => {
  const big = validateEntry({ name: 'Bus from Polokwane', attending: true, partySize: 80 });
  assert.equal(big.ok && big.entry.partySize, 20);
  const none = validateEntry({ name: 'A', message: 'x', attending: false, partySize: 9 });
  assert.equal(none.ok && none.entry.partySize, 1);
  const junk = validateEntry({ name: 'A', attending: true, partySize: 'lots' });
  assert.equal(junk.ok && junk.entry.partySize, 1);
});

test('links are refused, so the wall can’t be used for spam', () => {
  for (const message of ['Visit https://cheap.example', 'go to www.loans.co.za now', 'bestloans.com', 'win at lucky.xyz']) {
    const v = validateEntry({ name: 'Bot', message });
    assert.equal(v.ok, false, message);
    assert.match(!v.ok ? v.errors.message : '', /Links/);
  }
  assert.ok(validateEntry({ name: 'Thabo', message: 'Mr. Dlamini taught me maths. Rest well, sir.' }).ok);
});

test('replies close after the last funeral day; messages stay open', () => {
  const journey = [{ date: '2026-11-27' }, { date: '2026-11-28' }];
  assert.equal(rsvpOpen(journey, new Date('2026-11-28T15:00:00')), true);
  assert.equal(rsvpOpen(journey, new Date('2026-11-29T08:00:00')), false);
  assert.equal(rsvpOpen([], new Date()), true);
  const late = validateEntry({ name: 'Ayanda', attending: true }, false);
  assert.equal(late.ok, false);
  assert.match(!late.ok ? late.errors.message : '', /closed/);
  const lateWithWords = validateEntry({ name: 'Ayanda', message: 'Sorry I missed it.', attending: true }, false);
  assert.ok(lateWithWords.ok && !lateWithWords.entry.attending);
});

test('the headcount and the catering list', () => {
  const entries = [
    { id: '1', name: 'Lerato', message: 'Rest well', createdAt: '', attending: true, partySize: 3, hidden: false },
    { id: '2', name: '=HYPERLINK("x")', message: '', createdAt: '', attending: true, partySize: 1, hidden: true },
    { id: '3', name: 'Sipho', message: 'Thinking of you', createdAt: '', attending: false, partySize: 1, hidden: false },
  ];
  assert.equal(peopleComing(entries), 4);
  const csv = attendeesCsv(entries).split('\n');
  assert.equal(csv.length, 3);
  assert.equal(csv[1], 'Lerato,3,Rest well');
  // A name that looks like a formula is opened as text, never run.
  assert.equal(csv[2], `"'=HYPERLINK(""x"")",1,`);
});

test('when a message was written', () => {
  const now = new Date('2026-11-26T12:00:00');
  assert.equal(whenWritten('2026-11-26T11:59:40', now), 'Just now');
  assert.equal(whenWritten('2026-11-26T11:35:00', now), '25 min ago');
  assert.equal(whenWritten('2026-11-26T09:00:00', now), '3 hours ago');
  assert.equal(whenWritten('2026-11-25T20:00:00', now), 'Yesterday');
  assert.match(whenWritten('2026-11-12T09:00:00', now), /12 Nov/);
});
