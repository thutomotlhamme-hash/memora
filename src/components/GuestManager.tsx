'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { attendeesCsv, whenWritten, type FamilyEntry } from '@/lib/guestbook';
import { useNow } from '@/lib/hooks';
import { slugify } from '@/lib/memorial';
import { ConfirmSheet } from './ConfirmSheet';
import { useToast } from './Toast';

type Book = { entries: FamilyEntry[]; coming: number; replies: number; settings: { messages: boolean; rsvp: boolean } };

/** The family's view of the guestbook: who's coming (for catering) and every message, to keep or hide. */
export function GuestManager({ caseId, name, slug }: { caseId: string; name: string; slug: string }) {
  const toast = useToast();
  const now = useNow();
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<FamilyEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'messages' | 'coming'>('messages');

  useEffect(() => {
    let live = true;
    fetch(`/api/memorials/${caseId}/guestbook`)
      .then(async (r) => {
        const body = await r.json().catch(() => null);
        if (!live) return;
        if (r.ok) setBook(body as Book);
        else setError((body as { error?: string } | null)?.error ?? 'Could not load the messages.');
      })
      .catch(() => live && setError('No connection. Try again in a moment.'));
    return () => {
      live = false;
    };
  }, [caseId]);

  if (error) return <p className="note error">{error}</p>;
  if (!book) return <p className="muted">Loading messages…</p>;

  const patch = async (body: object) => {
    const r = await fetch(`/api/memorials/${caseId}/guestbook`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    return r?.ok ? r.json() : null;
  };
  const toggleHidden = async (e: FamilyEntry) => {
    const next = !e.hidden;
    setBook({ ...book, entries: book.entries.map((x) => (x.id === e.id ? { ...x, hidden: next } : x)) });
    if (!(await patch({ entryId: e.id, hidden: next }))) {
      setBook((b) => b && { ...b, entries: b.entries.map((x) => (x.id === e.id ? { ...x, hidden: !next } : x)) });
      toast('Could not change that message. Try again.', 'error');
    } else toast(next ? 'Hidden. Guests no longer see it.' : 'Shown on the memorial again.');
  };
  const setting = async (key: 'messages' | 'rsvp', on: boolean) => {
    const next = (await patch({ settings: { [key]: on } })) as Book | null;
    if (next) {
      setBook(next);
      toast(key === 'messages' ? (on ? 'Guests can leave messages.' : 'Messages are switched off. Guests no longer see them.') : on ? 'Guests can say they’ll be there.' : 'Replies are switched off.');
    } else toast('Could not save that. Try again.', 'error');
  };
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const r = await fetch(`/api/memorials/${caseId}/guestbook?entry=${removing.id}`, { method: 'DELETE' }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return toast('Could not delete it. Try again.', 'error');
    const gone = removing;
    setBook({ ...book, entries: book.entries.filter((x) => x.id !== gone.id), coming: book.coming - (gone.attending ? gone.partySize : 0), replies: book.replies - (gone.attending ? 1 : 0) });
    setRemoving(null);
    toast('Deleted.');
  };
  const download = () => {
    const blob = new Blob([attendeesCsv(book.entries)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slugify(name) || 'memorial'}-who-is-coming.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const messages = book.entries.filter((e) => e.message);
  const coming = book.entries.filter((e) => e.attending);

  return (
    <div className="gm">
      <header className="panel-head">
        <span className="eyebrow">{name}</span>
        <h1 className="h1">Messages & who’s coming.</h1>
        <p className="lede">
          What guests have written on the memorial, and who has said they’ll be at the funeral.{' '}
          <Link className="link chev" href={`/m/${slug}#messages`} target="_blank">
            See it as guests do
          </Link>
        </p>
      </header>

      <div className="gm-stats">
        <div>
          <strong>{book.coming}</strong>
          <span>{book.coming === 1 ? 'person coming' : 'people coming'}</span>
        </div>
        <div>
          <strong>{book.replies}</strong>
          <span>{book.replies === 1 ? 'reply' : 'replies'}</span>
        </div>
        <div>
          <strong>{messages.length}</strong>
          <span>{messages.length === 1 ? 'message' : 'messages'}</span>
        </div>
      </div>
      <p className="hint" style={{ margin: '-8px 0 28px' }}>
        A guide for catering, not a guest list: many people come without replying, so plan for more.
      </p>

      <div className="gm-switches card tint">
        <label className="gb-check">
          <input type="checkbox" checked={book.settings.messages} onChange={(e) => void setting('messages', e.target.checked)} />
          <span>Guests can leave messages on the memorial</span>
        </label>
        <label className="gb-check">
          <input type="checkbox" checked={book.settings.rsvp} onChange={(e) => void setting('rsvp', e.target.checked)} />
          <span>Guests can say they’ll be at the funeral</span>
        </label>
      </div>

      <div className="seg-tabs" role="tablist" aria-label="Show">
        <button type="button" role="tab" aria-selected={tab === 'messages'} onClick={() => setTab('messages')}>
          Messages ({messages.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'coming'} onClick={() => setTab('coming')}>
          Who’s coming ({coming.length})
        </button>
      </div>

      {tab === 'messages' ? (
        messages.length ? (
          <ul className="gm-list">
            {messages.map((e) => (
              <li key={e.id} className={e.hidden ? 'is-hidden' : ''}>
                <div>
                  <p className="gm-msg">{e.message}</p>
                  <small>
                    <strong>{e.name}</strong>
                    {now && ` · ${whenWritten(e.createdAt, now)}`}
                    {e.attending && ` · coming${e.partySize > 1 ? ` with ${e.partySize - 1} other${e.partySize > 2 ? 's' : ''}` : ''}`}
                    {e.hidden && ' · hidden from guests'}
                  </small>
                </div>
                <div className="gm-actions">
                  <button className="btn sm" type="button" onClick={() => void toggleHidden(e)}>
                    {e.hidden ? 'Show' : 'Hide'}
                  </button>
                  <button className="btn sm danger" type="button" onClick={() => setRemoving(e)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">No messages yet. Share the memorial link and they’ll appear here as guests write.</p>
        )
      ) : coming.length ? (
        <>
          <ul className="gm-list">
            {coming.map((e) => (
              <li key={e.id}>
                <div>
                  <p className="gm-msg">
                    <strong>{e.name}</strong>
                    {e.partySize > 1 && ` + ${e.partySize - 1}`}
                  </p>
                  <small>{now && whenWritten(e.createdAt, now)}</small>
                </div>
              </li>
            ))}
          </ul>
          <button className="btn" type="button" onClick={download}>
            Download the list (for Excel)
          </button>
        </>
      ) : (
        <p className="note">No replies yet. Guests can say they’ll be there from the memorial page.</p>
      )}

      <ConfirmSheet
        open={Boolean(removing)}
        title="Delete this message?"
        points={[
          removing?.attending ? 'It also takes their reply off the count of who’s coming.' : 'It’s removed from the memorial and from this list.',
          'Hiding it instead keeps it here for you, out of guests’ sight.',
        ]}
        confirm="Delete"
        tone="danger"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
