// A funeral home's colour, read from its logo: the most used colour that isn't
// white, black or grey, made dark enough to read on white paper. Pure, so the
// choice is tested; the branding editor feeds it the logo's pixels.

const hex = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
export const toHex = (r: number, g: number, b: number) => `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();

function hsl(r: number, g: number, b: number): { s: number; l: number } {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  return { s, l };
}

/** WCAG contrast of a colour against white. */
export function contrastOnWhite(r: number, g: number, b: number): number {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  return 1.05 / (L + 0.05);
}

/**
 * The logo's brand colour from RGBA pixels (as a canvas gives them), or null
 * when the logo is only black, white and greys. Darkened, keeping its hue,
 * until it reads on white (contrast 3 or more), as it's used for headings.
 */
export function logoColour(pixels: ArrayLike<number>): string | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  // Every pixel on a small logo, a sample on a big one: the answer is the same.
  const step = Math.max(1, Math.floor(pixels.length / 4 / 60_000)) * 4;
  for (let i = 0; i + 3 < pixels.length; i += step) {
    const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
    if (a < 128) continue;
    const { s, l } = hsl(r, g, b);
    if (s < 0.22 || l > 0.92 || l < 0.08) continue; // white paper, black type, greys
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const t = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    t.n++;
    t.r += r;
    t.g += g;
    t.b += b;
    buckets.set(key, t);
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const t of buckets.values()) if (!best || t.n > best.n) best = t;
  // A few stray coloured pixels (anti-aliasing) aren't a brand colour.
  const counted = [...buckets.values()].reduce((sum, t) => sum + t.n, 0);
  if (!best || best.n < 12 || best.n < counted * 0.08) return null;
  let [r, g, b] = [best.r / best.n, best.g / best.n, best.b / best.n];
  for (let i = 0; i < 20 && contrastOnWhite(r, g, b) < 3; i++) [r, g, b] = [r * 0.9, g * 0.9, b * 0.9];
  return toHex(r, g, b);
}
