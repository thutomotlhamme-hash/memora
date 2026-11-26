import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrastOnWhite, logoColour } from '../src/lib/brand-colour.ts';

/** A fake logo: n pixels of each colour, as RGBA. */
const logo = (...parts: [number, number, number, number, number?][]) => {
  const out: number[] = [];
  for (const [n, r, g, b, a = 255] of parts) for (let i = 0; i < n; i++) out.push(r, g, b, a);
  return out;
};

test('the logo’s main colour wins over white, black and grey', () => {
  const px = logo([5000, 255, 255, 255], [3000, 20, 20, 20], [800, 128, 128, 128], [1200, 0, 102, 51], [200, 200, 30, 30]);
  assert.equal(logoColour(px), '#006633');
});

test('transparent pixels are ignored', () => {
  assert.equal(logoColour(logo([5000, 230, 20, 20, 0], [400, 30, 60, 160])), '#1E3CA0');
});

test('a black-and-white logo has no colour to pick', () => {
  assert.equal(logoColour(logo([5000, 255, 255, 255], [3000, 0, 0, 0], [500, 90, 90, 90])), null);
  assert.equal(logoColour([]), null);
});

test('a few coloured edge pixels are not a brand colour', () => {
  assert.equal(logoColour(logo([5000, 0, 0, 0], [6, 200, 40, 40])), null);
});

test('a light colour is darkened until it reads on white, keeping its hue', () => {
  const c = logoColour(logo([2000, 250, 200, 40]))!;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  assert.ok(contrastOnWhite(r, g, b) >= 3, c);
  assert.ok(r > g && g > b, 'still a gold');
});
