import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENES, STATUS_VIDEO, flicker, hold, phase, pickVideoType, portraitZoom } from '../src/lib/motion-timeline.ts';

test('phases start at 0, end at 1, and never overshoot', () => {
  assert.equal(phase(0, 1, 2), 0);
  assert.equal(phase(5, 1, 2), 1);
  for (let t = 0; t < 4; t += 0.05) {
    const v = phase(t, 1, 2);
    assert.ok(v >= 0 && v <= 1);
  }
  assert.equal(phase(1, 1, 0), 1);
});

test('a held scene fades in, holds, then fades out', () => {
  assert.equal(hold(0, 1, 5), 0);
  assert.equal(hold(3, 1, 5), 1);
  assert.equal(hold(5, 1, 5), 0);
  assert.ok(hold(4.7, 1, 5) < 1);
});

test('the choreography fits inside the video and the portrait zoom is gentle', () => {
  assert.ok(SCENES.closing[0] + SCENES.closing[1] < STATUS_VIDEO.seconds, 'the closing scene settles before the end');
  assert.ok(SCENES.details[0] + 3 * SCENES.detailStagger + SCENES.details[1] < SCENES.closing[0], 'all four details land before the closing');
  assert.equal(portraitZoom(0), 1);
  assert.ok(portraitZoom(STATUS_VIDEO.seconds) <= 1.08 + 1e-9);
  for (let t = 0; t < 16; t += 0.1) assert.ok(flicker(t) > 0.79 && flicker(t) < 1.01);
});

test('MP4 first (WhatsApp), WebM as the fallback, nothing if the browser can’t record', () => {
  assert.deepEqual(pickVideoType((m) => m.startsWith('video/')), { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' });
  assert.deepEqual(pickVideoType((m) => m.startsWith('video/webm')), { mime: 'video/webm;codecs=vp9', ext: 'webm' });
  assert.equal(pickVideoType(() => false), null);
});
