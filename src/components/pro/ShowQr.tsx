'use client';

import { useState } from 'react';
import { QrImage } from '@/components/Share';

/** A link as a big QR code, for whoever is sitting across the table to scan with their phone. */
export function ShowQr({ url, label }: { url: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn sm" type="button" onClick={() => setOpen(true)}>
        QR
      </button>
      {open && (
        <div className="qr-sheet" role="dialog" aria-modal="true" aria-label={`QR code for ${label}`} onClick={() => setOpen(false)}>
          <div className="qr-sheet-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="h3">Scan with your phone’s camera</h2>
            <p className="muted small">{label}</p>
            <div className="qr-sheet-code">
              <QrImage url={url} label={`QR code: ${label}`} />
            </div>
            <button className="btn primary block" type="button" onClick={() => setOpen(false)} autoFocus>
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
