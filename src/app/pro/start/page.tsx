import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BrandMark } from '@/components/Brand';
import { JoinAccount, SetUpHome } from '@/components/pro/JoinForms';
import { Constellation } from '@/components/pro/studio/Constellation';
import { accountLabel, isPhoneLogin } from '@/lib/account-id';
import { FOUNDING, FREE_FUNERALS, PRO_PLANS, SUGGESTED_RETAIL_MINOR, formatMoney, foundingOpen, foundingUntilLabel } from '@/lib/plans';
import { getAccess } from '@/lib/server/access';
import { getSessionUser } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Start Memora Pro free',
  description: `Set up your funeral home on Memora in two minutes. Your first ${FREE_FUNERALS} funerals are free.`,
};

/** A funeral home signs itself up: an account, then its name and first branch. No link from Memora needed. */
export default async function StartPro() {
  const user = await getSessionUser();
  // Someone who already owns a home goes straight to it.
  if (user) {
    const access = await getAccess();
    const owned = [...(access?.principal.orgRoles.entries() ?? [])].find(([, roles]) => roles.has('org_owner'));
    if (owned) redirect(`/pro/dashboard?home=${owned[0]}`);
  }
  const step = user ? 2 : 1;
  const payg = PRO_PLANS.payg;
  return (
    <main className="join">
      <aside className="join-stage">
        <Constellation seed={41} count={80} />
        <Link href="/" className="join-mark" aria-label="Memora">
          <BrandMark size={26} /> <span>Memora</span>
        </Link>
        <div className="join-stage-copy">
          <span className="st-spark">Memora Pro · for funeral homes</span>
          <h1>Your first {FREE_FUNERALS} funerals are free.</h1>
          <p>Your name and logo on every memorial, programme and QR card. Set up takes two minutes, from your phone.</p>
          <ol className="join-path">
            <li>
              <b>Your details.</b> You become the owner of your funeral home on Memora.
            </li>
            <li>
              <b>Your logo.</b> Upload it and your colour is picked from it.
            </li>
            <li>
              <b>Your first family.</b> Send them a link, or start the memorial yourself. After {FREE_FUNERALS} free funerals, choose a plan in a minute: from{' '}
              {formatMoney(payg.overageMinor)} a funeral, which you include in your packages at {formatMoney(SUGGESTED_RETAIL_MINOR)}.
              {foundingOpen() ? ` Founding price: join before ${foundingUntilLabel()} and keep it for ${FOUNDING.lockMonths} months.` : ''}
            </li>
          </ol>
        </div>
      </aside>

      <section className="join-panel">
        <div className="join-panel-inner">
          <div className="join-progress" aria-label={`Step ${step} of 2`}>
            <span className={step >= 1 ? 'on' : ''} />
            <span className={step >= 2 ? 'on' : ''} />
          </div>
          <span className="st-eyebrow">Step {step} of 2</span>
          <h2>{step === 1 ? 'Your Memora account' : 'Your funeral home'}</h2>
          {!user ? (
            <>
              <p className="join-help">Use your email; it’s how you’ll log in. We email you a code once to check it’s you.</p>
              <JoinAccount cta="Continue to set up" />
            </>
          ) : (
            <>
              <p className="join-help">
                Signed in as {accountLabel(user.email)}. <Link href="/account?next=/pro/start">Not you?</Link>
              </p>
              <SetUpHome name="" phone={isPhoneLogin(user.email) ? accountLabel(user.email) : ''} />
            </>
          )}
        </div>
      </section>
    </main>
  );
}
