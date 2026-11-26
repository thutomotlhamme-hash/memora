'use client';

import { useState } from 'react';
import { useToast } from '@/components/Toast';
import { useNow } from '@/lib/hooks';
import { localDateKey, type Draft } from '@/lib/memorial';
import { MESSAGE_TITLES, messageForToday, readyMessage, whatsappLink, type MessageKind } from '@/lib/messages';

const KINDS: MessageKind[] = ['notice', 'reminder', 'thanks'];

/** The funeral notice, the day-before reminder and the thank-you, written and ready for WhatsApp. */
export function ReadyMessages({ draft, url }: { draft: Draft; url: string }) {
  const toast = useToast();
  const now = useNow();
  const [chosen, setChosen] = useState<MessageKind | null>(null);
  const [edits, setEdits] = useState<Partial<Record<MessageKind, string>>>({});
  if (!now) return null;
  const kind = chosen ?? messageForToday(draft.journey, localDateKey(now));
  const text = edits[kind] ?? readyMessage(kind, draft, url);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied. Paste it into any chat.');
    } catch {
      toast('Couldn’t copy. Select the text and copy it instead.', 'error');
    }
  };
  return (
    <div className="subsection">
      <div className="subsection-head">
        <span className="eyebrow plain">Messages</span>
        <h2 className="h3">Ready-made messages for WhatsApp.</h2>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Written for you, with the memorial link in each. Change any words before you send.
      </p>
      <div className="seg-tabs" role="tablist" aria-label="Which message">
        {KINDS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === kind} onClick={() => setChosen(k)}>
            {MESSAGE_TITLES[k].title}
          </button>
        ))}
      </div>
      <p className="hint" style={{ margin: '0 0 8px' }}>
        {MESSAGE_TITLES[kind].when}
      </p>
      <label className="sr-only" htmlFor="ready-message">
        {MESSAGE_TITLES[kind].title}
      </label>
      <textarea id="ready-message" className="textarea ready-msg" value={text} onChange={(e) => setEdits({ ...edits, [kind]: e.target.value })} />
      <div className="row" style={{ marginTop: 12 }}>
        <a className="btn primary" href={whatsappLink(text)} target="_blank" rel="noopener noreferrer">
          Send on WhatsApp
        </a>
        <button className="btn" type="button" onClick={() => void copy()}>
          Copy
        </button>
        {edits[kind] !== undefined && (
          <button className="btn" type="button" onClick={() => setEdits({ ...edits, [kind]: undefined })}>
            Start over
          </button>
        )}
      </div>
    </div>
  );
}
