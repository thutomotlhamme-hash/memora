// Timing for Memora's moving keepsakes (the WhatsApp status video). Pure maths,
// so the choreography is tested; the drawing lives in artifacts.ts.

/** 9:16 for WhatsApp, Instagram and TikTok status; small enough to send on data. */
export const STATUS_VIDEO = { width: 720, height: 1280, fps: 30, seconds: 16 } as const;

/** 0 before `start`, 1 after `start + duration`, eased in between. */
export function phase(t: number, start: number, duration: number, ease: (x: number) => number = easeOutCubic): number {
  if (duration <= 0) return t >= start ? 1 : 0;
  return ease(Math.min(1, Math.max(0, (t - start) / duration)));
}

/** Fades in at `start`, holds, and fades out by `end` (both fades `fade` seconds). */
export function hold(t: number, start: number, end: number, fade = 0.6): number {
  return Math.min(phase(t, start, fade), 1 - phase(t, end - fade, fade, easeInOut));
}

export const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

/** The scenes, in seconds. The portrait opens; the name; the details; the link to everything. */
export const SCENES = {
  glow: [0, 2.2],
  portrait: [0.4, 2.4],
  title: [1.8, 1],
  name: [2.6, 1.4],
  dates: [3.6, 1],
  words: [5.2, 1.4],
  details: [8, 0.7],
  detailStagger: 0.45,
  closing: [12.2, 1.2],
} as const;

/** A slow push in on the portrait over the whole video (Ken Burns): 1 → 1.08. */
export const portraitZoom = (t: number) => 1 + 0.08 * Math.min(1, Math.max(0, t / STATUS_VIDEO.seconds));

/** A candle's gentle flicker, the same on every play. */
export const flicker = (t: number) => 0.9 + 0.06 * Math.sin(t * 7.1) + 0.04 * Math.sin(t * 13.7 + 1.3);

/**
 * The best format this browser can record. WhatsApp wants MP4 (Safari and
 * recent Chrome record it); otherwise WebM, which Android shares fine.
 */
export function pickVideoType(isSupported: (type: string) => boolean): { mime: string; ext: 'mp4' | 'webm' } | null {
  const candidates: [string, 'mp4' | 'webm'][] = [
    ['video/mp4;codecs=avc1.42E01E', 'mp4'],
    ['video/mp4;codecs=avc1', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9', 'webm'],
    ['video/webm;codecs=vp8', 'webm'],
    ['video/webm', 'webm'],
  ];
  for (const [mime, ext] of candidates) if (isSupported(mime)) return { mime, ext };
  return null;
}
