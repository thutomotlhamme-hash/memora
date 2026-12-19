// Memora sells one product: Memora Complete, a one-off payment per memorial.
// The price is server-owned: checkout reads it from here, never from the browser.

export const CURRENCY = 'ZAR';

export const PRODUCT = {
  name: 'Memora Complete',
  amountMinor: 29900,
  /** Days the memorial stays public after publishing. */
  publicDays: 365,
  tagline: 'Through the first year, to the unveiling.',
  features: [
    'Memorial page with Live Funeral Mode',
    'Funeral journey with one-tap directions',
    'QR code, WhatsApp cards, a WhatsApp status video and printable programme',
    'Keepsake book and keepsake card',
    'Public for a full year, so it can be updated for the tombstone unveiling',
  ],
} as const;

export function archiveDate(from: Date): string {
  return new Date(from.getTime() + PRODUCT.publicDays * 86_400_000).toISOString();
}

export function formatMoney(amountMinor: number, currency = CURRENCY): string {
  // "R1,490" and "R14,500": comma thousands, as funeral homes write prices.
  const whole = amountMinor % 100 === 0;
  const n = new Intl.NumberFormat('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(Math.abs(amountMinor) / 100);
  return `${amountMinor < 0 ? '−' : ''}${currency === 'ZAR' ? 'R' : `${currency} `}${n}`;
}

export const PRICE_LABEL = formatMoney(PRODUCT.amountMinor);

// ---------------------------------------------------------------------------
// Memora Pro: the funeral-home engine, a separate proposition from families.
//
// Every plan is the same shape of contract: a monthly base fee, a number of
// published memorials included each month, a price for each one after that,
// and a once-off onboarding fee. Pay-as-you-go is simply "no base fee, nothing
// included". Enterprise uses the same shape with terms set per contract, so
// no plan needs code of its own.
// ---------------------------------------------------------------------------

export type ProPlan = 'payg' | 'pro' | 'pro_plus' | 'enterprise';

export const VAT_RATE = 0.15;

/** VAT may only be charged once Memora is VAT-registered (a VAT number is set). */
export function vatRateNow(): number {
  return process.env.NEXT_PUBLIC_VAT_NUMBER ? VAT_RATE : 0;
}

export type PlanDef = {
  name: string;
  /** The line the admin selector and invoices use. */
  short: string;
  forWho: string;
  monthlyMinor: number;
  /** Published memorials included each billing month. */
  includedMemorials: number;
  /** Each published memorial beyond the included ones (for PAYG: every memorial). */
  overageMinor: number;
  onboardingMinor: number;
  /** Branch allowance; null = set per contract. */
  branches: number | null;
  /** Priced by contract: not a checkout plan. */
  quoted?: boolean;
  agreementMonths: number | null;
  features: string[];
  /** The full price, shown crossed out beside the founding price while the founding offer is open. */
  list?: { monthlyMinor: number; overageMinor: number };
};

export const PRO_PLANS: Record<ProPlan, PlanDef> = {
  payg: {
    name: 'Pro Pay-as-you-go',
    short: 'Pro PAYG',
    forWho: 'For smaller funeral homes, and homes starting with Memora.',
    monthlyMinor: 0,
    includedMemorials: 0,
    overageMinor: 20000,
    list: { monthlyMinor: 0, overageMinor: 35000 },
    onboardingMinor: 0,
    branches: 1,
    agreementMonths: null,
    features: ['Your branding on every memorial, programme and QR card', 'Funeral dashboard and calendar', 'Family intake links', 'Run-sheets for the day', 'No commitment: stop any time'],
  },
  pro: {
    name: 'Pro',
    short: 'Pro',
    forWho: 'One branch doing about ten or more funerals a month.',
    monthlyMinor: 149000,
    includedMemorials: 10,
    overageMinor: 14900,
    list: { monthlyMinor: 249000, overageMinor: 24900 },
    onboardingMinor: 0,
    branches: 1,
    agreementMonths: null,
    features: [
      'Everything in Pay-as-you-go',
      'Owner, branch manager and arranger roles',
      'Team management',
      'Tradition templates',
      'Print and share centre',
      'Monthly reporting',
      'Priority support',
    ],
  },
  pro_plus: {
    name: 'Pro Plus',
    short: 'Pro Plus',
    forWho: 'Up to three branches under one owner.',
    monthlyMinor: 349000,
    includedMemorials: 30,
    overageMinor: 11900,
    list: { monthlyMinor: 549000, overageMinor: 19900 },
    onboardingMinor: 0,
    branches: 3,
    agreementMonths: null,
    features: ['Everything in Pro', 'Up to three branches, each with its own team', 'Central owner view across branches', 'Branch-level reporting', 'Your own memorial web address, where supported'],
  },
  enterprise: {
    name: 'Enterprise',
    short: 'Enterprise',
    forWho: 'For groups, franchises, insurers and high-volume operators.',
    monthlyMinor: 599000,
    includedMemorials: 60,
    overageMinor: 9900,
    onboardingMinor: 0,
    branches: null,
    quoted: true,
    agreementMonths: 12,
    features: ['Custom structure: regions, brands and branches', 'Group control centre, reporting and audit', 'Brand and template governance', 'Central billing across every home', 'Contracted service levels and an account manager'],
  },
};

/**
 * Founding funeral homes: the prices above are a launch price, shown against
 * the full price (each plan's \`list\`). Homes that join while the offer is
 * open keep their price for \`lockMonths\` (it's copied onto the home when it
 * signs up). After \`until\`, set the plans' prices to their list prices.
 */
export const FOUNDING = { until: '2027-03-31', lockMonths: 12 } as const;

/** Whether the founding offer is still open (South African date). */
export const foundingOpen = (now = new Date()) => periodDay(now) <= FOUNDING.until;

/** "31 March 2027". */
export const foundingUntilLabel = () => new Date(`${FOUNDING.until}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Today's date in South Africa, as 2026-12-19. */
const periodDay = (d: Date) => new Date(d.getTime() + 2 * 3_600_000).toISOString().slice(0, 10);

/** Every new funeral home's first published funerals are on us: they see it work before they pay. */
export const FREE_FUNERALS = 3;

/** What we suggest a home charges a family for a memorial in its package: the price families pay us directly. */
export const SUGGESTED_RETAIL_MINOR = PRODUCT.amountMinor;

/** Free funerals a home still has at the start of a month, from how many it published before. */
export const freeLeft = (publishedBefore: number) => Math.max(0, FREE_FUNERALS - Math.max(0, Math.floor(publishedBefore)));

export const isProPlan = (v: unknown): v is ProPlan => typeof v === 'string' && v in PRO_PLANS;

/** "Pro · R1,490/mo · 10 included · R149 extra": how the command centre names a plan. */
export function planLabel(plan: ProPlan): string {
  const p = PRO_PLANS[plan];
  if (p.quoted) return `${p.short} · Custom contract · from ${formatMoney(p.monthlyMinor)}/mo`;
  if (!p.monthlyMinor) return `${p.short} · ${formatMoney(p.overageMinor)} / funeral`;
  return `${p.short} · ${formatMoney(p.monthlyMinor)}/mo · ${p.includedMemorials} included · ${formatMoney(p.overageMinor)} extra`;
}

/** The commercial terms an invoice is worked out from (a funeral home's, or an enterprise contract's). */
export type BillingTerms = {
  monthlyFeeMinor: number;
  includedMemorials: number;
  /** Price of each memorial beyond the allowance. */
  perMemorialMinor: number;
  onboardingFeeMinor: number;
  onboardingPaid: boolean;
};

export type InvoiceLines = {
  monthly: number;
  included: number;
  memorials: number;
  /** Funerals this month covered by the home's first free funerals. */
  free: number;
  overageMemorials: number;
  overageRate: number;
  usage: number;
  onboarding: number;
  adjustments: number;
  /** Excluding VAT. */
  subtotal: number;
  vat: number;
  /** Including VAT. */
  totalInclVat: number;
  /** Excluding VAT (kept as "total" for the screens that already show it). */
  total: number;
};

/**
 * One month's invoice, worked out the same way everywhere. Only published
 * memorials count; the allowance resets each month; a home's first funerals are
 * free (freeFunerals); onboarding, when a contract sets one, is charged once.
 * Whole cents only, so it is the same every time it is worked out.
 */
export function proInvoice(terms: BillingTerms, memorials: number, firstInvoice: boolean, adjustmentsMinor = 0, vatRate = VAT_RATE, freeFunerals = 0): InvoiceLines {
  const used = Math.max(0, Math.floor(memorials));
  const included = Math.max(0, Math.floor(terms.includedMemorials ?? 0));
  // Free funerals cover what would otherwise be charged one by one, never the monthly fee.
  const free = Math.min(Math.max(0, Math.floor(freeFunerals)), Math.max(0, used - included));
  const overageMemorials = Math.max(0, used - included - free);
  const usage = overageMemorials * terms.perMemorialMinor;
  const onboarding = firstInvoice && !terms.onboardingPaid ? terms.onboardingFeeMinor : 0;
  const subtotal = Math.max(0, terms.monthlyFeeMinor + usage + onboarding + adjustmentsMinor);
  const vat = Math.round(subtotal * vatRate);
  return {
    monthly: terms.monthlyFeeMinor,
    included,
    memorials: used,
    free,
    overageMemorials,
    overageRate: terms.perMemorialMinor,
    usage,
    onboarding,
    adjustments: adjustmentsMinor,
    subtotal,
    vat,
    totalInclVat: subtotal + vat,
    total: subtotal,
  };
}

/** "2026-09" for the month containing this date, in South African time (what the business runs on). */
export function periodOf(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
}

/** The first moment of a billing month and of the next, in South African time. */
export function periodRange(period: string): [string, string] {
  const [y, m] = period.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1) - 2 * 3_600_000);
  const end = new Date(Date.UTC(y, m, 1) - 2 * 3_600_000);
  return [start.toISOString(), end.toISOString()];
}

/** A memorial becoming public under a funeral home (or a draft or preview, which never count). */
export type Publication = { caseId: string; orgId: string; status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; publishedAt: string | null };

/**
 * Published memorials per funeral home in one billing month. Each memorial
 * counts once, in the month it was first published: drafts, previews and
 * never-published memorials don't count, and editing, re-publishing or a
 * takedown and restore never count it again.
 */
export function billableUsage(rows: Publication[], period: string): Map<string, number> {
  const first = new Map<string, Publication>();
  for (const r of rows) {
    if (!r.publishedAt || r.status === 'DRAFT') continue;
    const had = first.get(r.caseId);
    if (!had || r.publishedAt < had.publishedAt!) first.set(r.caseId, r);
  }
  const out = new Map<string, number>();
  for (const r of first.values()) if (periodOf(new Date(r.publishedAt!)) === period) out.set(r.orgId, (out.get(r.orgId) ?? 0) + 1);
  return out;
}

// ---------------------------------------------------------------------------
// The first year: a memorial stays public until its archive date, a year after
// publishing, so it is there for the tombstone unveiling. The last months are
// when families plan the unveiling, and when Memora (and their funeral home)
// can help with the next event.
// ---------------------------------------------------------------------------

export const UNVEILING_WINDOW_DAYS = 90;

export type YearPhase = 'first_months' | 'unveiling_soon' | 'last_days' | 'ended';

export function publicYear(publishedAt: string | null, archiveAt: string | null, now = new Date()): { phase: YearPhase; daysLeft: number; elapsed: number; until: string } | null {
  if (!publishedAt || !archiveAt) return null;
  const start = new Date(publishedAt).getTime();
  const end = new Date(archiveAt).getTime();
  const total = Math.max(1, end - start);
  const daysLeft = Math.ceil((end - now.getTime()) / 86_400_000);
  const elapsed = Math.min(1, Math.max(0, (now.getTime() - start) / total));
  const phase: YearPhase = daysLeft <= 0 ? 'ended' : daysLeft <= 14 ? 'last_days' : daysLeft <= UNVEILING_WINDOW_DAYS ? 'unveiling_soon' : 'first_months';
  return { phase, daysLeft: Math.max(0, daysLeft), elapsed, until: archiveAt.slice(0, 10) };
}
