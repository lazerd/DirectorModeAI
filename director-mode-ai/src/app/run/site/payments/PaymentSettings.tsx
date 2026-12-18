'use client';

/**
 * How the club gets paid.
 *
 * One link, covering class sign-ups and court bookings. A club that already
 * takes cards through its own Square or PayPal pastes that link once here
 * instead of onto every class, and the Pay now button appears on every
 * confirmation page and email.
 *
 * The processor-connection panel says exactly where it stands. A greyed-out
 * "Connect Square" button that does nothing when clicked teaches a customer
 * that the software lies about what it can do, which costs more than the
 * missing feature.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

type Payments = {
  payment_link: string | null;
  payment_link_label: string | null;
  payment_note: string | null;
  link_on_programs: boolean;
  link_on_courts: boolean;
  provider: 'none' | 'square' | 'stripe';
  provider_status: string;
  provider_business_name?: string | null;
  /** CourtConnect: what a non-member pays to join a public game. Null/0 = off. */
  game_guest_fee_cents?: number | null;
};

/** What Square's round trip came back with (?square=… on this page). */
const SQUARE_RESULT: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: 'Square is connected. Sign-ups and bookings now offer “Pay by card” and are marked paid automatically.' },
  declined: { ok: false, text: 'Square was not connected — the request was declined on Square’s page.' },
  expired: { ok: false, text: 'That Square link expired. Tap Connect Square again.' },
  signin: { ok: false, text: 'Sign in to ClubMode, then tap Connect Square again.' },
  wrongclub: { ok: false, text: 'That Square connection was started from a different club or account. Start it again from here.' },
  failed: { ok: false, text: 'Square did not finish connecting. Try again in a minute.' },
};

const money = (cents: number) =>
  cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;

export default function PaymentSettings() {
  const [payments, setPayments] = useState<Payments | null>(null);
  const [providers, setProviders] = useState({ square: false, stripe: false });
  const [outstanding, setOutstanding] = useState({ programs_cents: 0, courts_cents: 0 });
  const [selling, setSelling] = useState({ courts_unpaid: false, classes_unpaid: false });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [squareResult, setSquareResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get('square');
    if (k && SQUARE_RESULT[k]) setSquareResult(SQUARE_RESULT[k]);
  }, []);

  async function disconnect() {
    if (!confirm('Disconnect Square? Sign-ups and bookings stop offering card payment until you reconnect.')) return;
    setBusy(true);
    const res = await fetch('/api/club-site/payments/disconnect', { method: 'POST' });
    setBusy(false);
    if (!res.ok) {
      setError('Could not disconnect Square. Try again.');
      return;
    }
    setSquareResult({ ok: true, text: 'Square is disconnected.' });
    load();
  }

  const load = useCallback(async () => {
    const res = await fetch('/api/club-site/payments');
    const j = (await res.json().catch(() => ({}))) as {
      payments?: Payments | null;
      providers?: { square: boolean; stripe: boolean };
      outstanding?: { programs_cents: number; courts_cents: number };
      selling?: { courts_unpaid: boolean; classes_unpaid: boolean };
      error?: string;
    };
    if (!res.ok) setError(j.error || 'Could not load your payment settings.');
    else {
      setPayments(
        j.payments ?? {
          payment_link: null,
          payment_link_label: null,
          payment_note: null,
          link_on_programs: true,
          link_on_courts: true,
          provider: 'none',
          provider_status: 'disconnected',
        },
      );
      if (j.providers) setProviders(j.providers);
      if (j.outstanding) setOutstanding(j.outstanding);
      if (j.selling) setSelling(j.selling);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save(patch: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/club-site/payments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string; payments?: Payments };
      if (!res.ok) {
        setError(j.error || 'Could not save.');
        return;
      }
      if (j.payments) setPayments(j.payments);
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-white/40">Loading…</p>;
  if (!payments) return <p className="text-red-300">{error || 'Could not load.'}</p>;

  const field =
    'w-full rounded-lg border border-white/10 bg-[#001820] px-3 py-2 text-sm focus:border-[#D3FB52]/50 focus:outline-none';
  const labelCls = 'mb-1 block text-[11px] font-semibold uppercase tracking-wider text-white/40';
  const hasLink = !!payments.payment_link;
  const owed = outstanding.programs_cents + outstanding.courts_cents;

  /*
   * The gap that is invisible from both ends.
   *
   * A club sets a $24 public court rate, never pastes a link, and every
   * confirmation quietly reads "settle up at the desk" — so the club believes
   * it is selling court time online while actually taking unpaid
   * reservations. The customer is not misled; the CLUB is. Said before
   * anything else on the page, because no other setting here matters until it
   * is fixed.
   */
  const unpaid: string[] = [];
  if (selling.courts_unpaid) unpaid.push('court time');
  if (selling.classes_unpaid) unpaid.push('classes');

  return (
    <div className="space-y-8">
      {/* ------------------------------------------- selling with no checkout */}
      {unpaid.length > 0 && (
        <div className="rounded-2xl border border-red-400/40 bg-red-400/[0.08] p-4">
          <div className="font-semibold text-red-200">
            You are charging for {unpaid.join(' and ')} with no way to take the money
          </div>
          <div className="mt-1 text-sm text-red-100/75">
            Every booking and sign-up currently says <em>settle up at the desk</em>, so people
            reserve without paying. Paste your Square, PayPal or Venmo link below and they each get
            a <strong>Pay now</strong> button instead — on the confirmation page and in the email.
          </div>
        </div>
      )}

      {/* -------------------------------------------------------- what's owed */}
      {owed > 0 && (
        <div className="rounded-2xl border border-amber-400/30 bg-amber-400/[0.07] p-4">
          <div className="font-semibold text-amber-200">{money(owed)} outstanding</div>
          <div className="mt-0.5 text-sm text-amber-100/70">
            {money(outstanding.programs_cents)} from class sign-ups,{' '}
            {money(outstanding.courts_cents)} from court bookings.{' '}
            {hasLink
              ? 'Everyone has a Pay now button; mark them paid as the money lands.'
              : 'Add a payment link below and they all get a Pay now button.'}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------ the link */}
      <section>
        <h2 className="font-display text-xl text-white">Your payment link</h2>
        <p className="mt-1 text-sm text-white/50">
          Paste the checkout you already use — Square, Stripe, PayPal, Venmo, anything with an
          https link. We put a <strong>Pay now</strong> button on every confirmation page and email.
          The money goes straight to you; we never touch it.
        </p>

        <div className="mt-4 grid gap-4">
          <div>
            <label className={labelCls} htmlFor="payment_link">
              Checkout link
            </label>
            <input
              id="payment_link"
              defaultValue={payments.payment_link ?? ''}
              placeholder="https://square.link/u/…"
              onBlur={(e) => {
                if (e.target.value.trim() === (payments.payment_link ?? '')) return;
                save({ payment_link: e.target.value });
              }}
              style={{ color: '#ffffff' }}
              className={field}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="payment_link_label">
                What the button says
              </label>
              <input
                id="payment_link_label"
                defaultValue={payments.payment_link_label ?? ''}
                placeholder="Pay now"
                onBlur={(e) => {
                  if (e.target.value.trim() === (payments.payment_link_label ?? '')) return;
                  save({ payment_link_label: e.target.value });
                }}
                style={{ color: '#ffffff' }}
                className={field}
              />
              <p className="mt-1 text-xs text-white/35">
                A Venmo link should not say &ldquo;Pay by card&rdquo;.
              </p>
            </div>
            <div>
              <label className={labelCls} htmlFor="payment_note">
                A line under the button
              </label>
              <input
                id="payment_note"
                defaultValue={payments.payment_note ?? ''}
                placeholder="Pay within 48 hours to keep your spot."
                onBlur={(e) => {
                  if (e.target.value.trim() === (payments.payment_note ?? '')) return;
                  save({ payment_note: e.target.value });
                }}
                style={{ color: '#ffffff' }}
                className={field}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5">
            {(
              [
                ['link_on_programs', 'Show it on class sign-ups'],
                ['link_on_courts', 'Show it on court bookings'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={payments[key]}
                  disabled={busy}
                  onChange={(e) => save({ [key]: e.target.checked })}
                />
                <span className="text-white/75">{label}</span>
              </label>
            ))}
          </div>
        </div>

        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
        {saved && <p className="mt-3 text-sm text-[#D3FB52]">Saved.</p>}

        <div
          className={`mt-5 rounded-xl border p-4 text-sm ${
            hasLink
              ? 'border-[#D3FB52]/30 bg-[#D3FB52]/[0.06] text-white/80'
              : 'border-white/10 bg-[#002838] text-white/60'
          }`}
        >
          {hasLink ? (
            <>
              <strong className="text-white">People can pay you online.</strong> Anyone who owes
              money sees your button and you click <em>Mark paid</em> when it lands. A class with
              its own link keeps that one.
            </>
          ) : (
            <>
              <strong className="text-white">Right now money is collected in person.</strong>{' '}
              Bookings and sign-ups record what is owed and say to settle up at the club. Paste a
              link above and that changes everywhere at once.
            </>
          )}
        </div>
      </section>

      {/* ------------------------------------- CourtConnect guest fee */}
      <GuestFee
        cents={payments.game_guest_fee_cents ?? null}
        squareConnected={payments.provider === 'square' && payments.provider_status === 'connected'}
        busy={busy}
        onSave={(c) => save({ game_guest_fee_cents: c })}
      />

      {/* -------------------------------------------------- the processor slot */}
      <section>
        <h2 className="font-display text-xl text-white">Card payments inside ClubMode</h2>
        <p className="mt-1 text-sm text-white/50">
          Connect your club&rsquo;s own Square and every class sign-up and court booking gets a
          &ldquo;Pay by card&rdquo; button. The money goes straight to your Square account, and
          ClubMode marks it paid for you.
        </p>
        {squareResult && (
          <p
            className={`mt-3 rounded-xl border px-4 py-3 text-sm ${
              squareResult.ok
                ? 'border-[#D3FB52]/30 bg-[#D3FB52]/[0.06] text-[#D3FB52]'
                : 'border-amber-400/30 bg-amber-400/[0.06] text-amber-200'
            }`}
          >
            {squareResult.text}
          </p>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(
            [
              ['square', 'Square', providers.square],
              ['stripe', 'Stripe', providers.stripe],
            ] as const
          ).map(([key, name, available]) => (
            <div
              key={key}
              className="rounded-2xl border border-white/[0.08] bg-[#002838] p-4"
            >
              <div className="font-semibold text-white">{name}</div>
              {payments.provider === key && payments.provider_status === 'connected' ? (
                <div className="mt-1 text-sm">
                  <p className="text-[#D3FB52]">
                    Connected{payments.provider_business_name ? ` — ${payments.provider_business_name}` : ''}.
                  </p>
                  <p className="mt-1 text-white/50">
                    Card payments go to this Square account and are marked paid automatically.
                  </p>
                  <button
                    onClick={disconnect}
                    disabled={busy}
                    className="mt-3 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:text-white disabled:opacity-40"
                  >
                    Disconnect
                  </button>
                </div>
              ) : key === 'stripe' ? (
                <p className="mt-1 text-sm text-white/45">Not available yet.</p>
              ) : available ? (
                <a
                  href={`/api/club-site/payments/connect/${key}`}
                  className="mt-3 inline-block rounded-lg bg-[#D3FB52] px-4 py-2 text-sm font-semibold text-[#001820]"
                >
                  Connect {name}
                </a>
              ) : (
                /*
                 * No OAuth app configured, so there is nothing to click. Says
                 * so instead of rendering a dead button — a control that does
                 * nothing teaches a customer that the software lies.
                 */
                <p className="mt-1 text-sm text-white/45">
                  Coming very soon — you&rsquo;ll connect with your own {name} login.
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-4 border-t border-white/[0.06] pt-6 text-sm">
        <Link href="/run/site" className="text-white/50 hover:text-white">
          ← Club site
        </Link>
        <Link href="/run/site/bookings" className="text-white/50 hover:text-white">
          Court bookings →
        </Link>
        <Link href="/run/site/classes" className="text-white/50 hover:text-white">
          Classes →
        </Link>
      </div>
    </div>
  );
}

/**
 * The guest fee for public games. Members host games on the club board, and a
 * host can make one public; a non-member who joins one pays this to the club.
 * It only works with the club's own Square connected (that is what takes the
 * card and marks it paid), so until then the box is shown but explains why it
 * can't be turned on.
 */
function GuestFee({
  cents,
  squareConnected,
  busy,
  onSave,
}: {
  cents: number | null;
  squareConnected: boolean;
  busy: boolean;
  onSave: (cents: number | null) => void;
}) {
  const on = (cents ?? 0) > 0;
  const [text, setText] = useState(on ? String((cents ?? 0) / 100) : '');
  const [bad, setBad] = useState<string | null>(null);
  const field =
    'w-28 rounded-lg border border-white/10 bg-[#001820] px-3 py-2 text-sm focus:border-[#D3FB52]/50 focus:outline-none';

  function commit() {
    const t = text.trim().replace(/^\$/, '');
    if (t === '' || Number(t) === 0) {
      setBad(null);
      if (on) onSave(null);
      return;
    }
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0 || n > 500) return setBad('Enter an amount between $1 and $500, or leave it blank for no fee.');
    setBad(null);
    const c = Math.round(n * 100);
    if (c !== cents) onSave(c);
  }

  return (
    <section>
      <h2 className="font-display text-xl text-white">Guest fee for public games</h2>
      <p className="mt-1 text-sm text-white/50">
        When a member makes their game public, people who aren&rsquo;t members can find it on your
        club&rsquo;s page and join. They pay this fee to the club before the spot is theirs. Members
        always play free. Leave it blank for no fee.
      </p>
      <div className="mt-4 flex items-center gap-3">
        <span className="text-white/60">$</span>
        <input
          inputMode="decimal"
          value={text}
          disabled={busy || (!squareConnected && !on)}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          placeholder="10"
          aria-label="Guest fee in dollars"
          style={{ color: '#ffffff' }}
          className={field}
        />
        <span className="text-sm text-white/50">{on ? 'per guest, per game' : 'No fee'}</span>
      </div>
      {bad && <p className="mt-2 text-sm text-red-300">{bad}</p>}
      {!squareConnected && (
        <p className="mt-3 text-sm text-amber-200/80">
          Connect Square below to charge a guest fee. The fee is paid by card and goes straight to
          your Square account.
        </p>
      )}
    </section>
  );
}
