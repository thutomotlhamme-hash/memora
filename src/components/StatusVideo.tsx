'use client';

import { useEffect, useRef, useState } from 'react';
import * as A from '@/lib/artifacts';
import { STATUS_VIDEO, pickVideoType } from '@/lib/motion-timeline';
import { displayName, type Draft } from '@/lib/memorial';
import { useToast } from './Toast';

type Made = { url: string; file: File };

/**
 * The moving announcement for WhatsApp status: previews live, then records a
 * 16-second video right on the phone (nothing is uploaded) to share or save.
 */
export function StatusVideo({ draft, url, slug, brand }: { draft: Draft; url: string; slug: string; brand: A.PrintBrand | null }) {
  const toast = useToast();
  const box = useRef<HTMLCanvasElement>(null);
  const render = useRef<((ctx: CanvasRenderingContext2D, t: number) => void) | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'recording' | 'done' | 'unsupported'>('loading');
  const [progress, setProgress] = useState(0);
  const [made, setMade] = useState<Made | null>(null);
  const recording = useRef(false);
  const [round, setRound] = useState(0);

  // Prepare once the card is on screen, then loop the preview while nothing is recording.
  useEffect(() => {
    const c = box.current;
    if (!c || !url) return;
    let live = true;
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void A.prepareStatusVideo({ draft, url, brand }).then(
          (r) => {
            if (!live) return;
            render.current = r;
            const ctx = c.getContext('2d')!;
            const start = performance.now();
            const loop = (now: number) => {
              if (!live) return;
              if (!recording.current) r(ctx, ((now - start) / 1000) % STATUS_VIDEO.seconds);
              raf = requestAnimationFrame(loop);
            };
            raf = requestAnimationFrame(loop);
            const type = typeof MediaRecorder === 'undefined' ? null : pickVideoType((m) => MediaRecorder.isTypeSupported(m));
            setState(type && 'captureStream' in c ? 'ready' : 'unsupported');
          },
          () => live && setState('unsupported'),
        );
      },
      { rootMargin: '200px' },
    );
    io.observe(c);
    return () => {
      live = false;
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [draft, url, brand, round]);

  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made]);

  const record = async () => {
    const c = box.current;
    const r = render.current;
    const type = pickVideoType((m) => MediaRecorder.isTypeSupported(m));
    if (!c || !r || !type) return;
    recording.current = true;
    setState('recording');
    setProgress(0);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        const ctx = c.getContext('2d')!;
        r(ctx, 0);
        const stream = c.captureStream(STATUS_VIDEO.fps);
        const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 4_000_000 });
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.onstop = () => resolve(new Blob(chunks, { type: type.mime.split(';')[0] }));
        rec.onerror = () => reject(new Error('Recording stopped.'));
        rec.start(500);
        const start = performance.now();
        const tick = (now: number) => {
          const t = (now - start) / 1000;
          if (t >= STATUS_VIDEO.seconds + 0.3) {
            r(ctx, STATUS_VIDEO.seconds);
            rec.stop();
            stream.getTracks().forEach((k) => k.stop());
            return;
          }
          r(ctx, Math.min(t, STATUS_VIDEO.seconds));
          setProgress(Math.min(1, t / STATUS_VIDEO.seconds));
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const file = new File([blob], `memora-${slug || 'memorial'}-status.${type.ext}`, { type: blob.type });
      setMade({ url: URL.createObjectURL(blob), file });
      setState('done');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not make the video.', 'error');
      setState('ready');
    }
    recording.current = false;
  };

  const share = async () => {
    if (!made) return;
    const data = { files: [made.file], title: displayName(draft.person), text: url };
    if (navigator.canShare?.(data)) {
      try {
        await navigator.share(data);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    save();
  };
  const save = () => {
    if (!made) return;
    const a = document.createElement('a');
    a.href = made.url;
    a.download = made.file.name;
    a.click();
  };

  return (
    <article className="artifact status-video">
      <div className="preview dark status-video-stage">
        {made ? (
          <video src={made.url} controls playsInline loop autoPlay muted aria-label={`Status video for ${displayName(draft.person)}`} />
        ) : (
          <canvas ref={box} width={STATUS_VIDEO.width} height={STATUS_VIDEO.height} aria-label={`Preview of the status video for ${displayName(draft.person)}`} />
        )}
        {state === 'recording' && (
          <div className="status-video-rec" role="status">
            <span className="rec-dot" aria-hidden="true" /> Making your video… {Math.round(progress * STATUS_VIDEO.seconds)}s / {STATUS_VIDEO.seconds}s
            <span className="status-video-bar" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
      </div>
      <div className="body">
        <span className="eyebrow plain">New · Video · 9:16 · {STATUS_VIDEO.seconds} seconds</span>
        <h2 className="h3">WhatsApp status video</h2>
        <p>
          The announcement, moving: their portrait, their name, where and when, and a QR code to everything. Made on your phone in {STATUS_VIDEO.seconds} seconds;
          nothing is uploaded.
        </p>
        {state === 'done' && made ? (
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" type="button" onClick={() => void share()}>
              Share
            </button>
            <button className="btn" type="button" onClick={save}>
              Save video
            </button>
            <button
              className="btn ghost"
              type="button"
              onClick={() => {
                URL.revokeObjectURL(made.url);
                setMade(null);
                setState('loading');
                setRound((r) => r + 1);
              }}
            >
              Make again
            </button>
          </div>
        ) : state === 'unsupported' ? (
          <p className="small muted" style={{ margin: 0 }}>
            This browser can’t record video. Open this page in Chrome or Safari on your phone, or share the announcement picture instead.
          </p>
        ) : (
          <button className="btn primary" type="button" disabled={state !== 'ready'} onClick={() => void record()}>
            {state === 'recording' ? 'Recording… keep this page open' : state === 'loading' ? 'Preparing…' : 'Make the video'}
          </button>
        )}
      </div>
    </article>
  );
}
