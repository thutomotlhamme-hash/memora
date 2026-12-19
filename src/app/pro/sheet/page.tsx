import { PrintButton } from '@/components/PrintButton';
import { QrImage } from '@/components/Share';
import { contact, siteUrl } from '@/lib/config';
import { FOUNDING, FREE_FUNERALS, PRO_PLANS, SUGGESTED_RETAIL_MINOR, formatMoney, foundingOpen, foundingUntilLabel } from '@/lib/plans';

export const metadata = { title: 'Memora for funeral homes · one-page sheet', robots: { index: false } };

// The founding offer ends on a date: re-render daily so the sheet drops it on time.
export const revalidate = 86400;

const phone = (digits: string) => (digits.startsWith('27') ? `0${digits.slice(2)}` : digits).replace(/^(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3');

/** One A4 page to leave behind at a funeral home: what it is, what it costs, how to start. Prices come from plans.ts. */
export default function ProSheet() {
  const payg = PRO_PLANS.payg;
  const pro = PRO_PLANS.pro;
  const demo = `${siteUrl()}/m/preview?demo=1`;
  const founding = foundingOpen();
  return (
    <main className="pitch">
      <div className="pitch-tools no-print">
        <PrintButton />
        <span className="small muted">Prints on one A4 page. In the print window, choose “Save as PDF” to send it on WhatsApp.</span>
      </div>
      <article className="pitch-page">
        <header className="pitch-head">
          <span className="eyebrow">Memora · for funeral homes</span>
          <h1 className="pitch-title">
            Every family you serve, <em>beautifully remembered.</em>
          </h1>
          <p className="pitch-lede">
            One link per funeral, with your name on it. Families share it on WhatsApp; guests get directions, the programme and live updates on the day.
          </p>
        </header>

        <section className="pitch-cols">
          <div>
            <h2>For your funeral home</h2>
            <ul>
              <li>
                <strong>Your brand on every funeral:</strong> the memorial page, the printed programme and the QR card.
              </li>
              <li>
                <strong>A profit line:</strong> include it in your packages at {formatMoney(SUGGESTED_RETAIL_MINOR)}, what families pay us directly, and keep
                the difference.
              </li>
              <li>
                <strong>Calmer days:</strong> “Where is it? What time?” answered for every guest. Your arranger moves the programme on from a phone.
              </li>
              <li>
                <strong>A headcount for catering:</strong> guests say they’re coming, and the family sees the number.
              </li>
              <li>
                <strong>Every funeral in one place,</strong> with roles for owners, branch managers and arrangers.
              </li>
            </ul>
          </div>
          <div>
            <h2>For the family and guests</h2>
            <ul>
              <li>A memorial page: their portrait, story and the funeral details.</li>
              <li>Each stop pinned at the right gate, with Google Maps, Apple Maps and Waze.</li>
              <li>Live on the day: what’s happening now, and the procession on the map.</li>
              <li>Messages of condolence, and “add to calendar”.</li>
              <li>The printable programme, WhatsApp cards, a status video and a keepsake book with every message.</li>
            </ul>
          </div>
        </section>

        <section className="pitch-steps">
          <h2>How it works</h2>
          <ol>
            <li>
              <strong>You start the memorial</strong> when the family comes in, or send them a link to fill in themselves.
            </li>
            <li>
              <strong>You publish it.</strong> The family shares one link and QR code with everyone.
            </li>
            <li>
              <strong>On the day,</strong> it runs itself by the clock, or your arranger runs it from a phone.
            </li>
          </ol>
        </section>

        <section className="pitch-price">
          <div>
            <h2>Pay per funeral</h2>
            <p className="pitch-amount">
              {founding && payg.list ? <s className="pro-was">{formatMoney(payg.list.overageMinor)}</s> : null}
              {formatMoney(payg.overageMinor)} <span>per funeral</span>
            </p>
            <p className="small">
              No monthly fee and no setup fee. You pay only when a memorial is published. Charge families {formatMoney(SUGGESTED_RETAIL_MINOR)} and keep{' '}
              {formatMoney(SUGGESTED_RETAIL_MINOR - payg.overageMinor)} a funeral.
            </p>
          </div>
          <div>
            <h2>{pro.name}</h2>
            <p className="pitch-amount">
              {founding && pro.list ? <s className="pro-was">{formatMoney(pro.list.monthlyMinor)}</s> : null}
              {formatMoney(pro.monthlyMinor)} <span>a month</span>
            </p>
            <p className="small">
              {pro.includedMemorials} funerals included, then {formatMoney(pro.overageMinor)} each. For homes doing more each month; bigger plans on request.
            </p>
          </div>
          <p className="pitch-free">
            <strong>Your first {FREE_FUNERALS} funerals are free.</strong> Try it on real funerals before you pay anything.
            {founding && (
              <>
                {' '}
                <strong>Founding parlour prices:</strong> join before {foundingUntilLabel()} and keep them for {FOUNDING.lockMonths} months.
              </>
            )}
          </p>
          <p className="tiny muted pitch-fine">Prices exclude VAT. Month to month: stop any time with a month’s notice.</p>
        </section>

        <footer className="pitch-foot">
          <div>
            <h2>Start free, on your next funeral.</h2>
            <p>
              WhatsApp <strong>{phone(contact.whatsapp)}</strong>
              {contact.email ? (
                <>
                  {' '}
                  · <strong>{contact.email}</strong>
                </>
              ) : null}
            </p>
            <p className="small">
              Sign up in two minutes: <strong>{siteUrl().replace(/^https?:\/\//, '')}/pro/start</strong>
            </p>
          </div>
          <div className="pitch-qr">
            <QrImage url={demo} label="QR code to an example memorial" />
            <span className="tiny">Scan to see an example</span>
          </div>
        </footer>
      </article>
    </main>
  );
}
