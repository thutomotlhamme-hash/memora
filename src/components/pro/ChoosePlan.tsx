'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useToast } from '@/components/Toast';
import { TERMS_VERSION } from '@/lib/config';
import { FOUNDING, PRO_PLANS, SUGGESTED_RETAIL_MINOR, formatMoney, foundingOpen, foundingUntilLabel, type ProPlan } from '@/lib/plans';

const CHOICES: ProPlan[] = ['payg', 'pro', 'pro_plus'];

const line = (id: ProPlan) => {
  const p = PRO_PLANS[id];
  return p.monthlyMinor
    ? `${formatMoney(p.monthlyMinor)} a month · ${p.includedMemorials} funerals included · then ${formatMoney(p.overageMinor)} each`
    : `${formatMoney(p.overageMinor)} per published funeral · no monthly fee`;
};

/**
 * A home in trial moves onto a plan by itself: pick one, say where invoices go,
 * agree to the terms. It's active at once; Memora invoices monthly.
 */
export function ChoosePlan({ orgId, email, used, free }: { orgId: string; email: string; used: number; free: number }) {
  const router = useRouter();
  const toast = useToast();
  const [plan, setPlan] = useState<ProPlan>('payg');
  const [billingEmail, setBillingEmail] = useState(email);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const left = Math.max(0, free - used);
  const founding = foundingOpen();

  const go = async () => {
    if (!agreed) return setError('Please agree to the Memora Pro terms to continue.');
    setBusy(true);
    setError('');
    const res = await fetch('/api/pro/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'org.goPaid', id: orgId, plan, billingEmail: billingEmail.trim(), agreed: true, termsVersion: TERMS_VERSION }),
    }).catch(() => null);
    const out = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) return setError(out?.error || 'No connection. Try again in a moment.');
    toast(out.message || 'Your plan is on.');
    router.refresh();
  };

  return (
    <section className="st-panel choose-plan" aria-labelledby="choose-plan-h">
      <span className="st-eyebrow">{left ? `${left} of ${free} free funerals left` : `Your ${free} free funerals are used`}</span>
      <h2 id="choose-plan-h">{left ? 'Choose your plan when you’re ready.' : 'Choose a plan to keep publishing.'}</h2>
      <p className="st-sub">
        It switches on straight away; no call needed. Charge families {formatMoney(SUGGESTED_RETAIL_MINOR)} in your packages and every funeral pays for itself. Prices
        exclude VAT. Month to month: stop or change with a month’s notice.
        {founding ? ` Founding prices until ${foundingUntilLabel()}.` : ''}
      </p>
      <div className="cp-options" role="radiogroup" aria-label="Plan">
        {CHOICES.map((id) => (
          <label key={id} className={`cp-option${plan === id ? ' on' : ''}`}>
            <input type="radio" name="plan" value={id} checked={plan === id} onChange={() => setPlan(id)} />
            <span>
              <strong>{PRO_PLANS[id].name}</strong>
              <small>{line(id)}</small>
              {founding && PRO_PLANS[id].list && (
                <small className="cp-founding">
                  Founding price, kept for {FOUNDING.lockMonths} months. Full price{' '}
                  {PRO_PLANS[id].list!.monthlyMinor ? `${formatMoney(PRO_PLANS[id].list!.monthlyMinor)} a month` : `${formatMoney(PRO_PLANS[id].list!.overageMinor)} a funeral`}.
                </small>
              )}
              <small className="muted">{PRO_PLANS[id].forWho}</small>
            </span>
          </label>
        ))}
      </div>
      <div className="field">
        <label htmlFor="cp-email">Email for invoices</label>
        <input id="cp-email" className="input" type="email" autoComplete="email" value={billingEmail} onChange={(e) => setBillingEmail(e.target.value)} placeholder="accounts@yourhome.co.za" />
        <span className="hint">Optional. Invoices also appear here under Plan & billing.</span>
      </div>
      <label className="gb-check">
        <input type="checkbox" checked={agreed} onChange={(e) => {
            setAgreed(e.target.checked);
            setError('');
          }} />
        <span>
          I agree to the{' '}
          <Link href="/terms#pro" target="_blank">
            Memora Pro terms
          </Link>{' '}
          for this funeral home.
        </span>
      </label>
      {error && (
        <p className="note error" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary" type="button" disabled={busy} onClick={() => void go()}>
        {busy ? 'Switching on…' : `Start ${PRO_PLANS[plan].name}`}
      </button>
    </section>
  );
}
