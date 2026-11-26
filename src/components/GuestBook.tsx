'use client';

import { useEffect, useState } from 'react';
import { MESSAGE_MAX, NAME_MAX, validateEntry, whenWritten, type PublicMessage, type PublicWall } from '@/lib/guestbook';
import { useNow } from '@/lib/hooks';

const SHOWN = 8;

const remembered = (slug: string): number => {
  try {
    return Number(localStorage.getItem(`memora:rsvp:${slug}`)) || 0;
  } catch {
    return 0;
  }
};

/**
 * Messages for the family, and "I'll be there". Loads after the page (the page
 * itself is cached); the wall refreshes itself every few seconds at the edge.
 */
export function GuestBook({ slug, name }: { slug: string; name: string }) {
  const now = useNow();
  const [wall, setWall] = useState<PublicWall | null>(null);
  const [mine, setMine] = useState<PublicMessage[]>([]);
  const [shown, setShown] = useState(SHOWN);
  const [form, setForm] = useState({ name: '', message: '', attending: false, partySize: 1, website: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [failure, setFailure] = useState('');
  const [coming, setComing] = useState(0);

  useEffect(() => {
    let live = true;
    fetch(`/api/live/${slug}/guestbook`)
      .then((r) => (r.ok ? r.json() : null))
      .then((w: PublicWall | null) => {
        if (!live || !w) return;
        setWall(w);
        setComing(remembered(slug));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [slug]);

  if (!wall || (!wall.open.messages && !wall.open.rsvp && !wall.messages.length)) return null;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setFailure('');
    // The same rules as the server, so mistakes show at once, also on a weak signal.
    const check = validateEntry({ ...form, message: wall.open.messages ? form.message : '', attending: wall.open.rsvp && form.attending }, wall.open.rsvp);
    if (!check.ok) return setErrors(check.errors);
    setErrors({});
    setState('sending');
    const res = await fetch(`/api/live/${slug}/guestbook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, attending: wall.open.rsvp && form.attending }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { id?: string; error?: string; errors?: Record<string, string> } | null;
    if (!res?.ok || !body?.id) {
      setState('idle');
      if (body?.errors) setErrors(body.errors);
      else setFailure(body?.error ?? 'No connection. Your message is still here; try again in a moment.');
      return;
    }
    if (form.message.trim() && wall.open.messages) setMine((m) => [{ id: body.id!, name: form.name.trim(), message: form.message.trim(), createdAt: new Date().toISOString() }, ...m]);
    if (form.attending && wall.open.rsvp) {
      setWall({ ...wall, coming: wall.coming + form.partySize });
      setComing(form.partySize);
      try {
        localStorage.setItem(`memora:rsvp:${slug}`, String(form.partySize));
      } catch {
        /* private browsing: fine */
      }
    }
    setForm({ name: form.name, message: '', attending: false, partySize: 1, website: '' });
    setState('sent');
  };

  const all = [...mine, ...wall.messages.filter((m) => !mine.some((x) => x.id === m.id))];
  const people = wall.coming;
  const canReply = wall.open.rsvp && !coming;

  return (
    <section className="m-section reveal" id="messages">
      <div className="m-section-grid">
        <header>
          <span className="eyebrow">Condolences</span>
        </header>
        <div>
          <h2 className="h2">{wall.open.messages ? 'Leave a message for the family.' : 'Will you be there?'}</h2>
          {people > 0 && (
            <p className="gb-coming" role="status">
              <span className="gb-coming-n">{people}</span> {people === 1 ? 'person has' : 'people have'} said they’ll be there{wall.open.rsvp ? '.' : ' to say goodbye.'}
            </p>
          )}
          {coming > 0 && wall.open.rsvp && (
            <p className="note" style={{ marginBottom: 20 }}>
              You said you’ll be there{coming > 1 ? `, with ${coming - 1} other${coming > 2 ? 's' : ''}` : ''}. Thank you; the family will know to expect you.
            </p>
          )}

          {(wall.open.messages || canReply) && (
            <form className="gb-form card tint" onSubmit={send} noValidate>
              {state === 'sent' && (
                <p className="note ok" role="status">
                  Thank you. The family will see your {wall.open.messages ? 'message' : 'reply'}.
                </p>
              )}
              <div className="field">
                <label htmlFor="gb-name">Your name</label>
                <input
                  id="gb-name"
                  className="input"
                  value={form.name}
                  maxLength={NAME_MAX}
                  autoComplete="name"
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    if (errors.name) setErrors({ ...errors, name: '' });
                  }}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'gb-name-err' : undefined}
                  placeholder="e.g. Lerato and the Mokoena family"
                />
                {errors.name && (
                  <span className="field-error" id="gb-name-err">
                    {errors.name}
                  </span>
                )}
              </div>
              {wall.open.messages && (
                <div className="field">
                  <label htmlFor="gb-message">Your message</label>
                  <textarea
                    id="gb-message"
                    className="textarea short"
                    value={form.message}
                    maxLength={MESSAGE_MAX}
                    onChange={(e) => {
                      setForm({ ...form, message: e.target.value });
                      if (errors.message) setErrors({ ...errors, message: '' });
                    }}
                    aria-invalid={Boolean(errors.message)}
                    aria-describedby={errors.message ? 'gb-message-err' : 'gb-message-hint'}
                    placeholder={`A memory of ${name || 'them'}, or a few words for the family`}
                  />
                  {errors.message ? (
                    <span className="field-error" id="gb-message-err">
                      {errors.message}
                    </span>
                  ) : (
                    <span className="hint" id="gb-message-hint">
                      Shown on this memorial. The family can remove any message.
                    </span>
                  )}
                </div>
              )}
              {canReply && (
                <div className="gb-attend">
                  <label className="gb-check">
                    <input type="checkbox" checked={form.attending} onChange={(e) => {
                      setForm({ ...form, attending: e.target.checked });
                      if (errors.message) setErrors({ ...errors, message: '' });
                    }} />
                    <span>I’ll be at the funeral</span>
                  </label>
                  {form.attending && (
                    <div className="gb-party" role="group" aria-label="How many of you are coming">
                      <span>How many of you?</span>
                      <button type="button" className="icon-btn" aria-label="One fewer" disabled={form.partySize <= 1} onClick={() => setForm({ ...form, partySize: form.partySize - 1 })}>
                        −
                      </button>
                      <output aria-live="polite">{form.partySize}</output>
                      <button type="button" className="icon-btn" aria-label="One more" disabled={form.partySize >= 20} onClick={() => setForm({ ...form, partySize: form.partySize + 1 })}>
                        +
                      </button>
                    </div>
                  )}
                </div>
              )}
              <label className="gb-trap" aria-hidden="true">
                Leave empty <input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
              </label>
              {failure && (
                <p className="note error" role="alert">
                  {failure}
                </p>
              )}
              <button className="btn primary" type="submit" disabled={state === 'sending'}>
                {state === 'sending' ? 'Sending…' : wall.open.messages ? (form.attending ? 'Send message and reply' : 'Send message') : 'Say I’ll be there'}
              </button>
            </form>
          )}

          {all.length > 0 && (
            <ul className="gb-wall" aria-label="Messages for the family">
              {all.slice(0, shown).map((m) => (
                <li key={m.id} className={`gb-msg${mine.some((x) => x.id === m.id) ? ' gb-new' : ''}`}>
                  <blockquote>{m.message}</blockquote>
                  <footer>
                    <strong>{m.name}</strong>
                    {now && <span> · {whenWritten(m.createdAt, now)}</span>}
                  </footer>
                </li>
              ))}
            </ul>
          )}
          {all.length > shown && (
            <button className="btn" type="button" onClick={() => setShown((n) => n + 12)}>
              Show more messages
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** In previews, before publishing: where the messages will go. */
export function GuestBookPreview() {
  return (
    <section className="m-section reveal" id="messages">
      <div className="m-section-grid">
        <header>
          <span className="eyebrow">Condolences</span>
        </header>
        <div>
          <h2 className="h2">Leave a message for the family.</h2>
          <p className="note">Once the memorial is published, guests can leave messages here and say they’ll be at the funeral, so you know how many people to expect.</p>
        </div>
      </div>
    </section>
  );
}
