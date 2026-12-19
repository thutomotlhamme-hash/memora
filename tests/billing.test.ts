import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOUNDING, FREE_FUNERALS, PRODUCT, PRO_PLANS, SUGGESTED_RETAIL_MINOR, billableUsage, foundingOpen, freeLeft, periodOf, periodRange, planLabel, proInvoice, type BillingTerms, type ProPlan, type Publication } from '../src/lib/plans.ts';

const termsOf = (plan: ProPlan, onboardingPaid = true): BillingTerms => ({
  monthlyFeeMinor: PRO_PLANS[plan].monthlyMinor,
  includedMemorials: PRO_PLANS[plan].includedMemorials,
  perMemorialMinor: PRO_PLANS[plan].overageMinor,
  onboardingFeeMinor: PRO_PLANS[plan].onboardingMinor,
  onboardingPaid,
});

test('the family product: Memora Complete is R299 once-off', () => {
  assert.equal(PRODUCT.amountMinor, 29900);
  assert.equal(PRODUCT.publicDays, 365);
});

test('the Pro price list', () => {
  assert.deepEqual(
    Object.fromEntries((Object.keys(PRO_PLANS) as ProPlan[]).map((p) => [p, [PRO_PLANS[p].monthlyMinor, PRO_PLANS[p].includedMemorials, PRO_PLANS[p].overageMinor, PRO_PLANS[p].onboardingMinor, PRO_PLANS[p].branches]])),
    {
      payg: [0, 0, 20000, 0, 1],
      pro: [149000, 10, 14900, 0, 1],
      pro_plus: [349000, 30, 11900, 0, 3],
      enterprise: [599000, 60, 9900, 0, null],
    },
  );
  assert.equal(planLabel('payg'), 'Pro PAYG · R200 / funeral');
  assert.equal(planLabel('pro'), 'Pro · R1,490/mo · 10 included · R149 extra');
  assert.equal(planLabel('pro_plus'), 'Pro Plus · R3,490/mo · 30 included · R119 extra');
  assert.equal(planLabel('enterprise'), 'Enterprise · Custom contract · from R5,990/mo');
  assert.ok(PRO_PLANS.enterprise.quoted, 'Enterprise is contracted, not checked out');
  assert.ok(!PRO_PLANS.payg.agreementMonths && !PRO_PLANS.pro.agreementMonths && !PRO_PLANS.pro_plus.agreementMonths, 'month to month');
});

test('a home buys at trade price and still earns on the family price', () => {
  for (const p of ['payg', 'pro', 'pro_plus'] as ProPlan[]) assert.ok(PRO_PLANS[p].overageMinor < SUGGESTED_RETAIL_MINOR, p);
  assert.equal(SUGGESTED_RETAIL_MINOR - PRO_PLANS.payg.overageMinor, 9900, 'R99 a funeral on pay-as-you-go');
});

test('Pay-as-you-go: no monthly fee, every funeral at R200, no onboarding', () => {
  const none = proInvoice(termsOf('payg', false), 0, true);
  assert.equal(none.subtotal, 0);
  const inv = proInvoice(termsOf('payg', false), 4, true);
  assert.equal(inv.overageMemorials, 4);
  assert.equal(inv.usage, 4 * 20000);
  assert.equal(inv.onboarding, 0);
  assert.equal(inv.subtotal, 80000);
  assert.equal(inv.vat, 12000);
  assert.equal(inv.totalInclVat, 92000);
});

test('Pro: ten funerals included, then R149 each; an onboarding fee only if a contract sets one', () => {
  assert.equal(proInvoice(termsOf('pro'), 0, false).subtotal, 149000, 'the base fee is due even in a quiet month');
  assert.equal(proInvoice(termsOf('pro'), 10, false).subtotal, 149000, 'ten are included');
  const busy = proInvoice(termsOf('pro'), 13, false);
  assert.equal(busy.overageMemorials, 3);
  assert.equal(busy.usage, 3 * 14900);
  assert.equal(busy.subtotal, 149000 + 44700);
  assert.equal(proInvoice(termsOf('pro', false), 2, true).onboarding, 0, 'no setup fee on the price list');
  const contract = { ...termsOf('pro', false), onboardingFeeMinor: 150000 };
  assert.equal(proInvoice(contract, 2, true).onboarding, 150000, 'a negotiated one goes on the first invoice');
  assert.equal(proInvoice(contract, 2, false).onboarding, 0, 'not on later invoices');
  assert.equal(proInvoice({ ...contract, onboardingPaid: true }, 2, true).onboarding, 0, 'not once paid');
});

test('Pro Plus: thirty included, then R119 each', () => {
  assert.equal(proInvoice(termsOf('pro_plus'), 30, false).subtotal, 349000);
  const inv = proInvoice(termsOf('pro_plus'), 36, false);
  assert.equal(inv.overageMemorials, 6);
  assert.equal(inv.subtotal, 349000 + 6 * 11900);
});

test('a home’s first three funerals are free, then it pays as normal', () => {
  assert.equal(FREE_FUNERALS, 3);
  assert.deepEqual([0, 1, 2, 3, 9].map(freeLeft), [3, 2, 1, 0, 0]);
  const payg = termsOf('payg', false);
  const first = proInvoice(payg, 2, true, 0, 0, freeLeft(0));
  assert.equal(first.free, 2);
  assert.equal(first.subtotal, 0, 'the first two cost nothing');
  const next = proInvoice(payg, 4, false, 0, 0, freeLeft(2));
  assert.equal(next.free, 1, 'one free left from the first month');
  assert.equal(next.overageMemorials, 3);
  assert.equal(next.subtotal, 3 * 20000);
  assert.equal(proInvoice(payg, 4, false, 0, 0, freeLeft(5)).subtotal, 4 * 20000, 'used up: every funeral is charged');
  const pro = proInvoice(termsOf('pro'), 12, false, 0, 0, 3);
  assert.equal(pro.free, 2, 'on a plan, they cover funerals beyond the allowance');
  assert.equal(pro.subtotal, 149000 + 0, 'and never the monthly fee');
  assert.equal(proInvoice(termsOf('pro'), 4, false, 0, 0, 3).free, 0, 'within the allowance nothing is used up');
});

test('Enterprise: the contract’s own terms, the same engine', () => {
  const contract: BillingTerms = { monthlyFeeMinor: 3500000, includedMemorials: 50, perMemorialMinor: 49900, onboardingFeeMinor: 950000, onboardingPaid: true };
  const inv = proInvoice(contract, 67, false);
  assert.equal(inv.overageMemorials, 17);
  assert.equal(inv.usage, 17 * 49900);
  assert.equal(inv.subtotal, 3500000 + 848300);
  const negotiated = proInvoice({ ...contract, monthlyFeeMinor: 4200000, includedMemorials: 80, perMemorialMinor: 42500 }, 95, false);
  assert.equal(negotiated.subtotal, 4200000 + 15 * 42500, 'overrides flow straight through');
});

test('credits and adjustments, and an invoice never goes below zero', () => {
  const inv = proInvoice(termsOf('pro'), 11, false, -14900);
  assert.equal(inv.subtotal, 149000);
  assert.equal(inv.adjustments, -14900);
  assert.equal(proInvoice(termsOf('payg'), 0, false, -50000).subtotal, 0);
  assert.equal(proInvoice(termsOf('pro'), 0, false, 25000).subtotal, 174000);
});

test('usage: only published memorials, counted once, in the month first published', () => {
  const rows: Publication[] = [
    { caseId: 'a', orgId: 'home', status: 'PUBLISHED', publishedAt: '2026-09-03T08:00:00Z' },
    { caseId: 'a', orgId: 'home', status: 'PUBLISHED', publishedAt: '2026-09-20T08:00:00Z' }, // re-published after an edit
    { caseId: 'b', orgId: 'home', status: 'ARCHIVED', publishedAt: '2026-09-10T08:00:00Z' }, // taken down later: still billed
    { caseId: 'c', orgId: 'home', status: 'DRAFT', publishedAt: null }, // draft / family link never finished
    { caseId: 'd', orgId: 'home', status: 'DRAFT', publishedAt: '2026-09-11T08:00:00Z' }, // a preview never counts
    { caseId: 'e', orgId: 'other', status: 'PUBLISHED', publishedAt: '2026-09-12T08:00:00Z' },
    { caseId: 'f', orgId: 'home', status: 'PUBLISHED', publishedAt: '2026-08-31T21:30:00Z' }, // 23:30 SA time on 31 Aug
    { caseId: 'g', orgId: 'home', status: 'PUBLISHED', publishedAt: '2026-08-31T22:30:00Z' }, // 00:30 SA time on 1 Sept
  ];
  const sept = billableUsage(rows, '2026-09');
  assert.equal(sept.get('home'), 3, 'a, b and g');
  assert.equal(sept.get('other'), 1);
  assert.equal(billableUsage(rows, '2026-08').get('home'), 1, 'f belongs to August');
  assert.equal(billableUsage(rows, '2026-10').get('home'), undefined, 'the allowance resets each month');
});

test('billing months run on South African time', () => {
  assert.equal(periodOf(new Date('2026-09-30T22:30:00Z')), '2026-10');
  assert.equal(periodOf(new Date('2026-09-30T21:30:00Z')), '2026-09');
  assert.deepEqual(periodRange('2026-10'), ['2026-09-30T22:00:00.000Z', '2026-10-31T22:00:00.000Z']);
});

test('the first year: public for 365 days, the unveiling window at the end', async () => {
  const { publicYear } = await import('../src/lib/plans.ts');
  const pub = '2026-01-10T10:00:00Z';
  const end = '2027-01-10T10:00:00Z';
  assert.equal(publicYear(null, end), null, 'drafts have no year yet');
  assert.equal(publicYear(pub, end, new Date('2026-03-01T10:00:00Z'))!.phase, 'first_months');
  const soon = publicYear(pub, end, new Date('2026-11-01T10:00:00Z'))!;
  assert.equal(soon.phase, 'unveiling_soon');
  assert.equal(soon.daysLeft, 70);
  assert.equal(publicYear(pub, end, new Date('2027-01-01T10:00:00Z'))!.phase, 'last_days');
  const over = publicYear(pub, end, new Date('2027-02-01T10:00:00Z'))!;
  assert.equal(over.phase, 'ended');
  assert.equal(over.daysLeft, 0);
  assert.equal(over.elapsed, 1);
});

test('VAT is only charged when Memora is VAT-registered', () => {
  const t = termsOf('pro');
  assert.equal(proInvoice(t, 0, false, 0, 0).vat, 0);
  assert.equal(proInvoice(t, 0, false, 0, 0).totalInclVat, 149000);
  assert.equal(proInvoice(t, 0, false).vat, 22350, 'the default rate is 15%');
});

test('founding prices: shown against the full price until the offer closes', () => {
  assert.equal(FOUNDING.until, '2027-03-31');
  assert.equal(foundingOpen(new Date('2027-03-31T21:30:00Z')), true, '23:30 on the last day in South Africa');
  assert.equal(foundingOpen(new Date('2027-03-31T22:30:00Z')), false, '00:30 the next day');
  for (const p of ['payg', 'pro', 'pro_plus'] as ProPlan[]) {
    const { list, monthlyMinor, overageMinor } = PRO_PLANS[p];
    assert.ok(list && list.overageMinor > overageMinor && list.monthlyMinor >= monthlyMinor, `${p}: the full price is above the founding price`);
  }
  assert.equal(PRO_PLANS.enterprise.list, undefined, 'Enterprise is priced by contract');
});
