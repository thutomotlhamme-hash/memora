import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messageForToday, readyMessage, whatsappLink } from '../src/lib/messages.ts';

const s = (id: string, type: string, title: string, date: string, time: string, address = '') =>
  ({ id, type, title, date, time, departTime: '', address, landmark: '', parking: '', transport: '', notes: '', lat: 0, lng: 0 }) as never;
const draft = {
  person: { firstName: 'Thandiwe', lastName: 'Khumalo', preferredName: 'Thandi', birthDate: '', passingDate: '', portraitPath: '', portraitUrl: '' },
  journey: [
    s('g', 'cemetery', 'Burial', '2026-11-28', '11:45', 'Avalon Cemetery'),
    s('v', 'vigil', 'Night vigil', '2026-11-27', '18:00', '12 Protea Road, Soweto'),
    s('c', 'church', 'Funeral service', '2026-11-28', '09:00', 'St Mary’s, Orlando'),
  ],
};
const url = 'https://memora.example/m/thandi-khumalo';

test('the funeral notice lists every stop in order, with the link', () => {
  const t = readyMessage('notice', draft, url);
  assert.match(t, /passing of Thandi Khumalo/);
  const order = ['Night vigil', 'Funeral service', 'Burial'].map((x) => t.indexOf(x));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(t, /Friday 27 November, 18:00: Night vigil, 12 Protea Road, Soweto/);
  assert.ok(t.includes(url));
});

test('the reminder is for the funeral day only, not the vigil', () => {
  const t = readyMessage('reminder', draft, url);
  assert.match(t, /tomorrow, Saturday 28 November/);
  assert.match(t, /09:00: Funeral service/);
  assert.ok(!t.includes('Night vigil'));
});

test('the thank-you names them and keeps the link', () => {
  const t = readyMessage('thanks', draft, url);
  assert.match(t, /family of Thandi Khumalo thanks/);
  assert.ok(t.includes(url));
});

test('the right message for the day', () => {
  assert.equal(messageForToday(draft.journey, '2026-11-20'), 'notice');
  assert.equal(messageForToday(draft.journey, '2026-11-27'), 'reminder');
  assert.equal(messageForToday(draft.journey, '2026-11-28'), 'reminder');
  assert.equal(messageForToday(draft.journey, '2026-11-29'), 'thanks');
  assert.equal(messageForToday([], '2026-11-29'), 'notice');
});

test('WhatsApp links carry the whole message', () => {
  assert.equal(decodeURIComponent(whatsappLink('Hi & bye\nnext').split('text=')[1]), 'Hi & bye\nnext');
});
