'use client';

import { useEffect, useRef, useState } from 'react';
import * as A from '@/lib/artifacts';
import { STATUS_VIDEO, pickVideoType } from '@/lib/motion-timeline';
import { displayName, type Draft } from '@/lib/memorial';
import { useToast } from './Toast';

type Made = { url: string; file: File; canShare: boolean; poster: string };
type Render = (ctx: CanvasRenderingContext2D, t: number) => void;

/** Plays the video once on the canvas while the recorder captures it. Resolves with the file. */
function recordOnce(c: HTMLCanvasElement, r: Render, onProgress: (p: number) => void, alive: () => boolean): Promise<{ blob: Blob; ext: string }> {
  const type = pickVideoType((m) => MediaRecorder.isTypeSupported(m));
  if (!type) return Promise.reject(new Error('This browser can’t record video.'));
  return new Promise((resolve, reject) => {
    const ctx = c.getContext('2d')!;
    r(ctx, 0);
    const stream = c.captureStream(STATUS_VIDEO.fps);
    const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 4_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => resolve({ blob: new Blob(chunks, { type: type.mime.split(';')[0] }), ext: type.ext });
    rec.onerror = () => reject(new Error('Recording stopped.'));
    rec.start(500);
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      if (!alive()) {
        rec.onstop = () => reject(new Error('cancelled'));
        rec.stop();
        stream.getTracks().forEach((k) => k.stop());
        return;
      }
      if (t >= STATUS_VIDEO.seconds + 0.3) {
        r(ctx, STATUS_VIDEO.seconds);
        rec.stop();
        stream.getTracks().forEach((k) => k.stop());
        return;
      }
      r(ctx, Math.min(t, STATUS_VIDEO.seconds));
      onProgress(Math.min(1, t / STATUS_VIDEO.seconds));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/**
 * The moving announcement for WhatsApp status. It makes itself as soon as the
 * card is on screen (on the phone; nothing is uploaded), then it's a video to
 * play, download or share.
 */
export function StatusVideo({ draft, url, slug, brand }: { draft: Draft; url: string; slug: string; brand: A.PrintBrand | null }) {
  const toast = useToast();
  const box = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'making' | 'done' | 'unsupported'>('loading');
  const [progress, setProgress] = useState(0);
  const [made, setMade] = useState<Made | null>(null);
  const name = displayName(draft.person);

  useEffect(() => {
    const c = box.current;
    if (!c || !url) return;
    let live = true;
    let raf = 0;
    // Without a recorder, the card still shows the animation as a looping preview.
    const preview = (r: Render) => {
      const ctx = c.getContext('2d')!;
      const start = performance.now();
      const loop = (now: number) => {
        if (!live) return;
        r(ctx, ((now - start) / 1000) % STATUS_VIDEO.seconds);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    };
    // Browsers pause drawing in hidden tabs, so only record while the page is in view.
    const whenVisible = () => (document.hidden ? new Promise<void>((ok) => document.addEventListener('visibilitychange', () => ok(), { once: true })) : Promise.resolve());
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void A.prepareStatusVideo({ draft, url, brand })
          .then(async (r) => {
            if (!live) return;
            const canRecord = typeof MediaRecorder !== 'undefined' && 'captureStream' in c && pickVideoType((m) => MediaRecorder.isTypeSupported(m));
            if (!canRecord) {
              setState('unsupported');
              return preview(r);
            }
            await whenVisible();
            if (!live) return;
            setState('making');
            const { blob, ext } = await recordOnce(c, r, (p) => live && setProgress(p), () => live);
            if (!live) return;
            // The cover before it plays: the portrait and the name, not the dark opening.
            r(c.getContext('2d')!, 5);
            const poster = c.toDataURL('image/jpeg', 0.85);
            const file = new File([blob], `memora-${slug || 'memorial'}-status.${ext}`, { type: blob.type });
            setMade({ url: URL.createObjectURL(blob), file, canShare: Boolean(navigator.canShare?.({ files: [file] })), poster });
            setState('done');
          })
          .catch((err) => {
            if (!live) return;
            setState('unsupported');
            toast(err instanceof Error ? err.message : 'Could not make the video.', 'error');
          });
      },
      { rootMargin: '200px' },
    );
    io.observe(c);
    return () => {
      live = false;
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [draft, url, brand, slug, toast]);

  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made]);

  const download = () => {
    if (!made) return;
    const a = document.createElement('a');
    a.href = made.url;
    a.download = made.file.name;
    a.click();
  };
  const share = async () => {
    if (!made) return;
    try {
      await navigator.share({ files: [made.file], title: name, text: url });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) download();
    }
  };

  return (
    <article className="artifact status-video">
      <div className="preview dark status-video-stage">
        {made ? (
          <video src={made.url} poster={made.poster} controls playsInline preload="auto" aria-label={`Status video for ${name}`} />
        ) : (
          <canvas ref={box} width={STATUS_VIDEO.width} height={STATUS_VIDEO.height} aria-label={`Status video for ${name}, being made`} />
        )}
        {state === 'making' && (
          <div className="status-video-rec" role="status">
            <span className="rec-dot" aria-hidden="true" /> Making your video… {Math.round(progress * STATUS_VIDEO.seconds)}s / {STATUS_VIDEO.seconds}s
            <span className="status-video-bar" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
      </div>
      <div className="body">
        <span className="eyebrow plain">New · Video · 9:16 · {STATUS_VIDEO.seconds} seconds</span>
        <h2 className="h3">WhatsApp status video</h2>
        <p>The announcement, moving: their portrait, their name, where and when, and a QR code to everything. Made on this device; nothing is uploaded.</p>
        {state === 'done' && made ? (
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" type="button" onClick={download}>
              Download video
            </button>
            {made.canShare && (
              <button className="btn" type="button" onClick={() => void share()}>
                Share
              </button>
            )}
          </div>
        ) : state === 'unsupported' ? (
          <p className="small muted" style={{ margin: 0 }}>
            This browser can’t save video. Open this page in Chrome or Safari on your phone, or share the announcement picture instead.
          </p>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            {state === 'making' ? 'Your video is being made. Keep this page open; it’s ready in a few seconds.' : 'Getting your video ready…'}
          </p>
        )}
      </div>
    </article>
  );
}
