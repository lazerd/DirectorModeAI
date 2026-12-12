'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ASSUMED_PAY_MONTH, MONTHS, assessmentOnlySummary, assessmentTiming, monthlyProjection, reservePlan, type Component, type MonthlyCheck, type MonthTiming, type PlanOption, type ReservePlan, type YearMonth, type YearRow } from '@/lib/boardroom/reserve';
import { axisUsd, capitalSummary, FUNDING_TO_CONFIRM, fundingComparison, horizons, monthLow, niceTicks, type ComparisonRow } from '@/lib/boardroom/reserveView';
import { Badge, Button, Disclosure, ErrorLine, Field, T, inputCls, usd, useAct } from './ui';

const d = (c: number | null | undefined) => (c == null ? '' : String(c / 100));

/** A reserve component, in full: the page reruns the projection here when the collection month changes. */
type Comp = Component;

/** Guess which planned component a quote is for, so the same work isn't counted twice. Mirrors guessQuoteComponent in reserve.ts. */
function guess(cs: Comp[], quoteCents: number): string {
  const same = cs.filter((c) => c.cost_cents === quoteCents);
  return same.length === 1 ? same[0].id : '';
}

export type Known = Record<string, { year: number; month: number; source: string }>;
/** Who must approve each way of paying, from the club's rules (memberApprovalNote). Null: no rule on file. */
export type Approval = { assessment: string | null; borrowing: string | null };
const ASSESSMENT_FALLBACK = 'Check the bylaws first: no rule on assessments is on file, and many clubs need a member vote for one.';
type Settings = { reserve_cents: number; committed_cents: number; floor_cents: number; annual_contribution_cents: number; inflation_pct: number; interest_pct: number; member_units: number; as_of?: string | null };
const monthValue = (m?: { year: number; month: number } | null) => (m ? `${m.year}-${String(m.month).padStart(2, '0')}` : '');
const parseMonth = (v: string): YearMonth | null => { const x = /^(\d{4})-(\d{2})$/.exec(v); return x ? { year: Number(x[1]), month: Number(x[2]) } : null; };

/** Series colours: navy is the saved plan, gold the proposed scenario (only in Compare). */
const NAVY = '#0B1B2B';
const GOLD = '#B08D57';
const BELOW = '#C98A7B';
type View = 'saved' | 'quote' | 'compare';

/**
 * The whole Capital & reserves screen. "Saved plan" is the club's settings and components; "With quote"
 * reruns the same projection with the quote in it; "Compare" draws both on the chart (navy saved, gold
 * proposed) while the cards and tables show the quote. The control switches every card, the chart and
 * every table together, so the page never mixes scenarios unlabelled. The quote's payment month and
 * year travel inside the plan (reserve.ts), so the year-end table, chart, cards and months all agree.
 *  1. Can we afford this one project today?
 *  2. Can we afford everything planned over the next 5 years?
 *  3. What keeps every year-end at or above the floor?
 *  4. Does the floor hold month by month (the policy says "at all times")?
 */
export function CapitalPlanner({ plan: base, components, defaultQuote, settings, percentFunded, percentFundedHint, known, defaultPayMonth, approval = { assessment: null, borrowing: null } }: { plan: ReservePlan; components: Comp[]; defaultQuote: number; settings: Settings; percentFunded: number | null; percentFundedHint: string; known: Known; defaultPayMonth: { year: number; month: number } | null; approval?: Approval }) {
  const { run, busy, error } = useAct();
  const firstGuess = guess(components, defaultQuote);
  const [f, setF] = useState({ quote: String(defaultQuote / 100), months: '12', component_id: firstGuess, pay_month: monthValue(defaultPayMonth ?? (firstGuess ? known[firstGuess] : null)) });
  const [r, setR] = useState<any>(null);
  const [view, setView] = useState<View>('saved');
  const [assessmentMonth, setAssessmentMonth] = useState(1);
  const hasQuote = !!r?.plan;
  const withQuote = view !== 'saved' && hasQuote;
  const comparing = view === 'compare' && hasQuote;
  // A quote carries its own payment date inside the plan (reserve.ts); these are the club's notes for everything else.
  const timing: MonthTiming = useMemo(() => ({
    assessmentMonth,
    paymentMonths: Object.fromEntries(Object.entries(known).map(([id, m]) => [id, { year: m.year, month: m.month }])),
  }), [assessmentMonth, known]);
  // One set of dated cash flows: the server's plan is projected with a January collection. When the board
  // picks another month, rerun the same plan here so every option's assessment and contribution are re-sized
  // and every year-end row (and its interest) uses the month the money actually arrives.
  const shown: ReservePlan = withQuote ? r.plan : base;
  const plan: ReservePlan = useMemo(
    () => ((shown.timing?.assessmentMonth ?? 1) === assessmentMonth ? shown
      : reservePlan(components, settings, shown.planYear, { years: shown.years, quote: shown.quote, timing })),
    [shown, assessmentMonth, components, settings, timing],
  );
  const qCents = Math.round(Number(f.quote.replace(/[$,]/g, '')) * 100) || 0;
  const quoteName = r?.plan?.quoteComponent ? `for ${r.plan.quoteComponent}` : 'as new work';
  const paidLabel = (p?: { year: number; month: number } | null) => (p ? `paid ${MONTHS[p.month - 1]} ${p.year}` : 'payment month not entered');
  const quoteText = hasQuote ? `${usd(r.plan.quote?.cents)} ${quoteName}, ${paidLabel(r.pay)}` : '';
  const scenario = comparing ? `Saved plan compared with this quote: ${quoteText}` : withQuote ? `With this quote: ${quoteText}` : 'Saved plan';
  const tag = withQuote ? 'With quote' : 'Saved plan';
  // The inputs behind the result on screen; if the form has changed since, say so rather than mix the two.
  const [ranWith, setRanWith] = useState<typeof f | null>(null);
  const stale = !!r && !!ranWith && (ranWith.quote !== f.quote || ranWith.component_id !== f.component_id || ranWith.pay_month !== f.pay_month || ranWith.months !== f.months);

  const monthly = (rows: YearRow[], startCash = plan.startCash) => monthlyProjection(rows, settings, startCash, timing);
  const m = monthly(plan.baseline.rows);
  const mBase = comparing ? monthly(base.baseline.rows, base.startCash) : null;
  const check = plan.baseline.check;
  const sum = capitalSummary(plan, m);
  const sumBase = mBase ? capitalSummary(base, mBase) : null;
  // The project being weighed: the quote's payment month once run, otherwise the month on the form (the open motion's).
  const projectMonth: YearMonth | null = withQuote ? (r.pay ?? { year: base.planYear, month: ASSUMED_PAY_MONTH }) : parseMonth(ranWith?.pay_month ?? f.pay_month);

  async function runQuote() {
    const x = await run('scenario', f, { refresh: false });
    if (x) { setR(x); setRanWith(f); setView('quote'); }
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="z-20 flex sm:sticky sm:top-[60px] flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DDD0] bg-white/95 px-4 py-3 backdrop-blur lg:top-4">
        <p className="min-w-0 text-sm sm:text-base"><span className="text-[#6B675F]">Showing</span> <b>{scenario}</b></p>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <Segmented label="Scenario" value={view} onChange={(v) => setView(v as View)} options={[['saved', 'Saved plan'], ['quote', 'With quote', !hasQuote], ['compare', 'Compare', !hasQuote]]} />
          {!hasQuote && (
            <p className="text-[13px] text-[#6B675F]">
              <a href="#q1" onClick={(e) => { e.preventDefault(); document.getElementById('q1')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => document.getElementById('q1-quote')?.focus({ preventScroll: true }), 350); }}
                className="inline-flex min-h-[44px] items-center font-semibold text-[#7A5C2E] underline underline-offset-2 hover:text-[#0B1B2B] sm:min-h-0">Enter a quote in question 1</a>{' '}to turn on With quote and Compare.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3 sm:gap-6">
          <Primary label="Available reserves" value={usd(sum.available)} note="After commitments" sub={`${usd(settings.reserve_cents)} less ${usd(settings.committed_cents)} committed. The same in every scenario.`} />
          <Primary label="Lowest projected cash" tag={tag} value={usd(sum.lowest?.cents)} tone={sum.cushion != null && sum.cushion < 0 ? 'red' : undefined} note={sum.lowest?.label ?? 'No months projected'}
            sub={sumBase ? `Saved plan: ${usd(sumBase.lowest?.cents)} in ${sumBase.lowest?.label ?? '—'}.` : `The lowest point in the next ${m.rows.length} months, month by month.${m.resolved ? '' : ' Some payment months are assumed.'}`} />
          <Primary label="Reserve floor" value={usd(sum.floor)}
            note={sum.cushion == null ? 'Set by the board' : <Badge tone={sum.cushion >= 0 ? 'green' : 'red'}>{sum.cushion >= 0 ? `${usd(sum.cushion)} cushion` : `${usd(-sum.cushion)} below the floor`}</Badge>}
            sub="The board’s minimum balance, at all times." />
        </div>
        <div className="grid divide-y divide-[#EFE9DE] rounded-xl border border-[#E4DDD0] bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <Secondary label={`Lowest year-end, ${plan.years} years`} value={usd(check.minBalance)} note={`${check.worstYear ?? '—'}${check.gap ? `: ${usd(check.gap)} below the floor` : ''}`} red={check.gap > 0} />
          <Secondary label="First year-end below the floor" value={check.firstShort ? String(check.firstShort) : `None in ${plan.years} years`} note={check.yearsBelow ? `${check.yearsBelow} year-end${check.yearsBelow === 1 ? '' : 's'} below` : `Floor ${usd(plan.floor)}`} red={!!check.firstShort} />
          <Secondary label="Percent funded" value={percentFunded != null ? `${Math.round(percentFunded * 100)}%` : '—'} note="Today, the same in every scenario" />
        </div>
        <div className="rounded-xl border border-[#E4DDD0] bg-white px-4 sm:px-6">
          <Disclosure summary="How this is calculated">
            <div className="space-y-3 pb-4 text-sm leading-relaxed text-[#3D3B37]">
              <p><b>Lowest projected cash</b> is the month-by-month view (question 4): contributions arrive as one twelfth of the year each month, and each project is paid at the start of its month, before that month’s contribution. Work with no payment month is assumed paid in July. <b>Year-end figures</b> (questions 2 and 3) add up those same months, so each December balance equals that year’s closing cash.</p>
              <p><b>Interest</b> is {settings.interest_pct}% a year, credited monthly at {settings.interest_pct}% ÷ 12 on the balance at the start of each month plus any assessment collected that month. Money collected in December earns one month of interest that year; a project payment stops earning the month after it is paid. Each year’s interest in the reconciliation table is the sum of its twelve months. Changing the collection month in question 4 reruns every option, so the assessment and contribution amounts are sized for that month.</p>
              <p><b>Percent funded:</b> {percentFundedHint}</p>
              <ul className="list-disc space-y-1 pl-5">{plan.assumptions.map((a, i) => <li key={i}>{a}</li>)}{m.notes.map((a, i) => <li key={`m${i}`}>{a}</li>)}</ul>
            </div>
          </Disclosure>
        </div>
      </div>

      <Chart a={comparing ? base : plan} b={comparing ? plan : null} mA={comparing ? mBase! : m} mB={comparing ? m : null} projectMonth={projectMonth} settings={settings} tag={tag} />

      <section id="q1" className="scroll-mt-28 rounded-xl border border-[#E4DDD0] bg-white lg:scroll-mt-24">
        <Head n={1} title="Can we afford this one project today?" />
        <div className="grid gap-6 p-4 sm:p-6 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Project quote ($)"><input id="q1-quote" inputMode="decimal" className={inputCls} value={f.quote} onChange={(e) => { const q = e.target.value; const id = guess(components, Math.round(Number(q.replace(/[$,]/g, '')) * 100) || 0) || f.component_id; setF({ ...f, quote: q, component_id: id }); }} /></Field>
              <Field label="Collect over (months)"><input inputMode="numeric" className={inputCls} value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></Field>
            </div>
            <Field label="Is this work already in the plan?" hint="Pick the component it replaces so it is counted once, not twice.">
              <select className={inputCls} value={f.component_id} onChange={(e) => setF({ ...f, component_id: e.target.value, pay_month: f.pay_month || monthValue(known[e.target.value]) })}>
                <option value="">No, it’s new work on top of the plan</option>
                {components.map((c) => <option key={c.id} value={c.id}>{c.name} (estimate {usd(c.cost_cents)})</option>)}
              </select>
            </Field>
            <Field label="When is the contractor paid?" hint={`From the quote or motion. The whole payment is charged in that month and year; if that’s a different year from the component’s scheduled replacement, the replacement moves with it. Leave blank if not known: it is then charged in ${base.planYear} and assumed paid in July (mid-year), in the year-end table and the month-by-month check alike.`}>
              <input type="month" className={inputCls} value={f.pay_month} onChange={(e) => setF({ ...f, pay_month: e.target.value })} />
            </Field>
            <Button busy={!!busy} disabled={!qCents} onClick={runQuote}>Run the numbers</Button>
            <ErrorLine error={error} />
          </div>
          <div className="lg:col-span-3">
            {!r ? <p className="text-sm text-[#55534E]">Enter a quote and run the numbers. This answer is cash only: what’s left today if the club pays for this one project, before any new contributions and ignoring the rest of the schedule. The whole page then switches to “With quote”; the control at the top switches back, or compares the two.</p> : !withQuote ? (
              <div className="rounded-lg border border-dashed border-[#D9D1C2] p-4 text-sm text-[#55534E]">
                <p className="font-semibold text-[#0B1B2B]">The saved plan has no quote in it.</p>
                <p className="mt-1">Your {usd(r.plan?.quote?.cents ?? qCents)} quote result is under “With quote” at the top. Switch back to see it, or run the numbers again.</p>
              </div>
            ) : (
              <div className="space-y-2 rounded-lg bg-[#FBF9F5] p-4 text-sm sm:text-base">
                <p className="text-sm font-semibold text-[#6B4F22]">If you paid this quote today</p>
                <p className="pb-1 text-[13px] text-[#6B675F]">From today’s cash, before any new contributions. The rest of the page follows the payment date{r.pay ? ` (${MONTHS[r.pay.month - 1]} ${r.pay.year})` : ''}.</p>
                {stale && <p className="rounded-md bg-[#FFFBF2] px-2 py-1 text-[13px] font-semibold text-[#7A4F00]">The inputs have changed since this was run. Run the numbers again to update the page.</p>}
                <Row k="Reserve cash after commitments" v={usd(r.cashAfterCommitments)} />
                <Row k="Less this project" v={`−${usd(r.plan?.quote?.cents ?? qCents)}`} />
                <Row k="Left after paying for it" v={usd(r.cashAfterProject)} red={r.cashAfterProject < 0} bold />
                <Row k="Board’s floor" v={usd(base.floor)} />
                <Row k={r.gap > 0 ? 'Short of the floor by' : 'Above the floor by'} v={usd(r.gap > 0 ? r.gap : r.cashAfterProject - base.floor)} red={r.gap > 0} bold />
                {r.gap > 0 && r.oneTimePerUnit != null && (
                  <div className="mt-2 rounded-md bg-white p-3 ring-1 ring-[#EFE9DE]">
                    <p className="text-sm font-semibold text-[#6B4F22]">To close this gap with a member assessment</p>
                    <p className="mt-1"><b>{usd(r.oneTimePerUnit)}</b> per membership once, or <b>{usd(r.monthlyPerUnit)}</b> a month for {f.months} months.</p>
                    <p className="mt-1 text-[13px] text-[#7A4F00]">{approval.assessment ?? ASSESSMENT_FALLBACK}</p>
                  </div>
                )}
                <p className="pt-1 text-[13px] text-[#6B675F]">{r.plan?.quoteComponent ? `Counted once: this quote replaces the ${r.plan.quoteComponent} estimate in the plan.` : 'Not linked to a planned component, so it is added on top of the scheduled work.'}</p>
                {r.notes?.map((n: string, i: number) => <p key={i} className="text-[13px] text-[#6B675F]">{n}</p>)}
              </div>
            )}
          </div>
        </div>
      </section>

      <FiveYear plan={plan} scenario={tag} />
      <Options plan={plan} monthly={(rows) => monthly(rows)} timing={timing} approval={approval} scenario={tag} />
      <Monthly m={m} plan={plan} scenario={tag} assessmentMonth={assessmentMonth} setAssessmentMonth={setAssessmentMonth} />
    </div>
  );
}

/** A small segmented control with 44px targets. Disabled options stay visible so the choice is discoverable. */
function Segmented({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string, boolean?][] }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-[#F1EEE8] p-1 text-sm font-semibold">
      {options.map(([k, l, disabled]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} disabled={disabled} onClick={() => onChange(k)}
          className={`min-h-[44px] rounded-md px-2.5 sm:px-3 ${value === k ? 'bg-[#0B1B2B] text-white' : 'text-[#0B1B2B] hover:bg-white/70'} disabled:cursor-not-allowed disabled:text-[#8F8A80] disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B08D57]`}>{l}</button>
      ))}
    </div>
  );
}

function Primary({ label, value, note, sub, tone, tag }: { label: string; value: string; note: ReactNode; sub?: string; tone?: 'red'; tag?: string }) {
  return (
    <div className="rounded-xl border border-[#E4DDD0] bg-white p-4 sm:p-6">
      <p className="flex flex-wrap items-center gap-2 text-sm text-[#55534E]">{label}{tag && <span className="rounded bg-[#F1EEE8] px-1.5 py-0.5 text-[13px] font-semibold text-[#55534E]">{tag}</span>}</p>
      <p className={`mt-2 ${T.figure} ${tone === 'red' ? 'text-[#8E3A28]' : 'text-[#0B1B2B]'}`}>{value}</p>
      <div className="mt-2 text-base font-semibold text-[#0B1B2B]">{note}</div>
      {sub && <p className="mt-1 text-[13px] text-[#6B675F]">{sub}</p>}
    </div>
  );
}

function Secondary({ label, value, note, red }: { label: string; value: string; note: string; red?: boolean }) {
  return (
    <div className="px-4 py-3 sm:px-6">
      <p className="text-[13px] text-[#6B675F]">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${red ? 'text-[#8E3A28]' : 'text-[#0B1B2B]'}`}>{value}</p>
      <p className="text-[13px] text-[#6B675F]">{note}</p>
    </div>
  );
}

type Pt = { key: string; label: string; tick: string; a: number; b: number | null; detail: string; project: boolean };

/**
 * Reserve balance chart. Annual: closing balance each year end over a chosen horizon. Monthly: the lowest
 * cash in each of the next 24 months. A labelled dollar axis, a dashed floor line whose label stays in view
 * when the plot scrolls sideways on a phone, the lowest point labelled on the chart, and the project's year
 * or month highlighted. In Compare, navy is the saved plan and gold the proposed scenario.
 */
function Chart({ a, b, mA, mB, projectMonth, settings, tag }: { a: ReservePlan; b: ReservePlan | null; mA: MonthlyCheck; mB: MonthlyCheck | null; projectMonth: YearMonth | null; settings: Settings; tag: string }) {
  const [mode, setMode] = useState<'annual' | 'monthly'>('annual');
  const [horizon, setHorizon] = useState(Math.min(10, a.years)); // 10 years by default: near-term dips stay readable; 20 and 30 are one click away
  const [hover, setHover] = useState<number | null>(null);
  const floor = a.floor;
  const n = Math.min(horizon, a.years);
  const items = (r: YearRow) => (r.items.length ? ` (${r.items.join(', ')})` : '');
  const pts: Pt[] = mode === 'annual'
    ? a.baseline.rows.slice(0, n).map((r, i) => {
        const rb = b?.baseline.rows[i];
        return {
          key: String(r.year), label: String(r.year), tick: i === 0 || r.year % 5 === 0 ? String(r.year) : '', a: r.end, b: rb ? rb.end : null,
          project: projectMonth?.year === r.year,
          detail: rb ? `${r.year}: saved plan closes at ${usd(r.end)}; with quote ${usd(rb.end)}. Spending ${usd(rb.spend)}${items(rb)}.` : `${r.year}: closes at ${usd(r.end)}. Spending ${r.spend ? usd(r.spend) : 'none'}${items(r)}.`,
        };
      })
    : mA.rows.map((r, i) => {
        const rb = mB?.rows[i];
        const spent = (x: typeof r) => (x.items.length ? ` Paid: ${x.items.map((y) => `${y.name} ${usd(y.cents)}`).join(', ')}.` : '');
        return {
          key: r.label, label: `${MONTHS[r.month - 1]} ${r.year}`, tick: r.month === 1 ? r.label : r.month % 3 === 1 ? MONTHS[r.month - 1].slice(0, 3) : '', a: monthLow(r), b: rb ? monthLow(rb) : null,
          project: !!projectMonth && projectMonth.year === r.year && projectMonth.month === r.month,
          detail: rb ? `${MONTHS[r.month - 1]} ${r.year}: lowest cash ${usd(monthLow(r))} on the saved plan; ${usd(monthLow(rb))} with quote.${spent(rb)}` : `${MONTHS[r.month - 1]} ${r.year}: lowest cash ${usd(monthLow(r))}.${spent(r)}`,
        };
      });
  const focus = (p: Pt) => (p.b ?? p.a);
  const lowIdx = pts.reduce((best, p, i) => (best < 0 || focus(p) < focus(pts[best]) ? i : best), -1);
  const values = pts.flatMap((p) => (p.b == null ? [p.a] : [p.a, p.b]));
  const lo = Math.min(floor, ...values), hi = Math.max(floor, ...values);
  const ticks = niceTicks(lo, hi + (hi - Math.min(0, lo)) * 0.12);
  const t0 = ticks[0], t1 = ticks[ticks.length - 1];
  const y = (v: number) => ((v - t0) / (t1 - t0)) * 100;
  const base = y(0);
  const H = 260;
  const slot = mode === 'monthly' ? 30 : b ? 26 : 20;
  const floorY = y(floor);
  const nearFloor = (t: number) => Math.abs(y(t) - floorY) * H / 100 < 30;
  const anyBelow = !b && pts.some((p) => p.a < floor);
  const first = pts[0]?.label, last = pts[pts.length - 1]?.label;
  const title = mode === 'annual' ? `Reserve balance at each year end, ${first}–${last}` : `Lowest cash each month, ${first} to ${last}`;
  const lowP = pts[lowIdx];
  const readout = hover != null && pts[hover] ? pts[hover].detail
    : lowP ? `${mode === 'annual' ? 'Lowest year end' : 'Lowest month'}${b ? ' with quote' : ''}: ${usd(focus(lowP))} in ${lowP.label}${focus(lowP) < floor ? `, ${usd(floor - focus(lowP))} below the floor` : `, ${usd(focus(lowP) - floor)} above the floor`}. Point at a bar for its figures.` : '';

  return (
    <section className="rounded-xl border border-[#E4DDD0] bg-white">
      <div className="space-y-3 border-b border-[#EFE9DE] px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className={T.card}>{title}</h2>
          <span className="rounded bg-[#F1EEE8] px-1.5 py-0.5 text-[13px] font-semibold text-[#55534E]">{b ? 'Compare' : tag}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Annual or monthly" value={mode} onChange={(v) => { setMode(v as 'annual' | 'monthly'); setHover(null); }} options={[['annual', 'Annual'], ['monthly', 'Monthly']]} />
          {mode === 'annual'
            ? <Segmented label="Years shown" value={String(n)} onChange={(v) => { setHorizon(Number(v)); setHover(null); }} options={horizons(a.years).map((h) => [String(h), `${h} years`] as [string, string])} />
            : <span className="text-sm text-[#55534E]">Next {pts.length} months</span>}
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[#3D3B37]">
          {b ? <>
            <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: NAVY }} />Saved plan</li>
            <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: GOLD }} />With quote</li>
          </> : anyBelow ? <>
            <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: NAVY }} />At or above the floor</li>
            <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: BELOW }} />Below the floor</li>
          </> : null}
          <li className="flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-[#8E3A28]" />Floor {usd(floor)}</li>
          {projectMonth && pts.some((p) => p.project) && <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#B08D57]/25 ring-1 ring-[#B08D57]/50" />Project {mode === 'annual' ? 'year' : 'month'}</li>}
        </ul>
      </div>
      <div className="px-2 pb-4 pt-6 sm:px-6">
        <div className="flex">
          {/* Dollar axis. Stays put while the plot scrolls, so the floor label is always readable. */}
          <div className="relative w-[78px] shrink-0" style={{ height: H }} aria-hidden>
            {ticks.map((t) => (nearFloor(t) ? null : <span key={t} className="absolute right-2 translate-y-1/2 text-[13px] tabular-nums text-[#6B675F]" style={{ bottom: `${y(t)}%` }}>{axisUsd(t)}</span>))}
            <span className="absolute right-1 z-20 translate-y-1/2 rounded bg-white px-1 text-right text-[13px] font-semibold leading-tight text-[#8E3A28]" style={{ bottom: `${floorY}%` }}>Floor<br />{usd(floor)}</span>
          </div>
          <div className="min-w-0 flex-1 overflow-x-auto" onMouseLeave={() => setHover(null)}>
            <div style={{ minWidth: pts.length * slot }}>
              <div className="relative" style={{ height: H }} role="img" aria-label={`${title}. Floor ${usd(floor)}. ${readout}`}>
                {ticks.map((t) => <div key={t} className={`absolute inset-x-0 border-t ${t === 0 && t0 < 0 ? 'border-[#9E978A]' : 'border-[#EFE9DE]'}`} style={{ bottom: `${y(t)}%` }} />)}
                <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-dashed border-[#8E3A28]" style={{ bottom: `${floorY}%` }} />
                <div className="absolute inset-0 flex">
                  {pts.map((p, i) => {
                    const bar = (v: number, color: string) => {
                      const top = y(v);
                      return <div className="relative flex-1"><div className={`absolute inset-x-0 ${v >= 0 ? 'rounded-t-[4px]' : 'rounded-b-[4px]'}`} style={{ bottom: `${Math.min(top, base)}%`, height: `${Math.max(Math.abs(top - base), 0.6)}%`, background: color }} /></div>;
                    };
                    const isLow = i === lowIdx;
                    const align = i < 2 ? 'left-0' : i > pts.length - 3 ? 'right-0' : 'left-1/2 -translate-x-1/2';
                    return (
                      <div key={p.key} className={`relative h-full flex-1 ${p.project ? 'bg-[#B08D57]/15' : ''} ${hover === i ? 'bg-[#0B1B2B]/5' : ''}`} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
                        <div className="absolute inset-y-0 left-1/2 flex -translate-x-1/2 gap-[2px]" style={{ width: b ? 'min(30px, 84%)' : 'min(24px, 72%)' }}>
                          {bar(p.a, b ? NAVY : p.a < floor ? BELOW : NAVY)}
                          {p.b != null && bar(p.b, GOLD)}
                        </div>
                        {isLow && (
                          <span className={`pointer-events-none absolute z-20 whitespace-nowrap rounded bg-white px-1.5 py-0.5 text-[13px] font-semibold tabular-nums text-[#0B1B2B] shadow-sm ring-1 ring-[#E4DDD0] ${align}`} style={{ bottom: `calc(${Math.max(y(focus(p)), base)}% + 8px)` }}>
                            Lowest {usd(focus(p))}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="mt-2 flex text-[13px] text-[#6B675F]" aria-hidden>{pts.map((p) => <span key={p.key} className="flex-1 whitespace-nowrap text-center">{p.tick}</span>)}</div>
            </div>
          </div>
        </div>
        <p className="mt-3 min-h-[44px] px-2 text-sm text-[#0B1B2B] sm:px-0" aria-live="polite">{readout}</p>
        <p className="px-2 text-[13px] text-[#6B675F] sm:px-0">
          {mode === 'annual'
            ? 'Each bar is the closing balance after that year’s scheduled replacements, at the planned contribution. Year ends only: Monthly shows the months in between.'
            : 'Each bar is the lowest cash in that month: right after any project is paid, before that month’s contribution arrives.'}
          {' '}{settings.inflation_pct}% construction inflation · {settings.interest_pct}% interest · {usd(a.currentContribution)} a year contribution. The year-by-year table is in question 2.
        </p>
      </div>
    </section>
  );
}

function Monthly({ m, plan, scenario, assessmentMonth, setAssessmentMonth }: { m: MonthlyCheck; plan: ReservePlan; scenario: string; assessmentMonth: number; setAssessmentMonth: (n: number) => void }) {
  const [all, setAll] = useState(false);
  const hasAssessment = m.rows.some((r) => r.assessment);
  const list = all ? m.rows : m.rows.slice(0, 12);
  const lo = m.lowest;
  return (
    <section className="rounded-xl border border-[#E4DDD0] bg-white">
      <Head n={4} title="Does the floor hold month by month?" right={<span className="text-[13px] text-[#6B675F]">{scenario} · next 24 months</span>} />
      <div className="space-y-4 p-4 sm:p-6">
        <p className="text-sm text-[#55534E]">The reserve policy says the floor applies at all times. Question 2 checks year ends; this checks every month of the next {m.rows.length} for the plan shown, the same monthly check question 3 runs for each way of paying. Contributions arrive as one twelfth of the year each month, each project is paid in its month, and the project is paid before that month’s contribution comes in.</p>
        {lo && (
          <p className={`text-base font-semibold ${m.passes ? 'text-[#2F5D45]' : 'text-[#8E3A28]'}`}>
            {m.passes
              ? `Yes, on these dates. The lowest point is ${usd(Math.min(lo.low, lo.end))} in ${lo.label}, above the ${usd(m.floor)} floor.`
              : `No. Cash falls to ${usd(Math.min(lo.low, lo.end))} in ${lo.label}, ${usd(m.floor - Math.min(lo.low, lo.end))} below the floor; ${m.below.length} month${m.below.length === 1 ? ' is' : 's are'} below it (${m.below.length > 4 ? `${m.below.slice(0, 3).map((r) => r.label).join(', ')} and ${m.below.length - 3} more` : m.below.map((r) => r.label).join(', ')}).`}
          </p>
        )}
        <div className={`rounded-lg border-l-4 px-4 py-3 text-sm ${m.resolved ? 'border-[#5B7B6A] bg-[#EEF4EF]' : 'border-[#C9962E] bg-[#FFFBF2]'}`}>
          <p className="font-semibold">{m.resolved ? 'Project payment months are known.' : 'Some project payment months are assumed.'}</p>
          {m.unresolved.map((u, i) => <p key={i} className="text-[13px] text-[#55534E]">{u}</p>)}
          <p className="text-[13px] text-[#55534E]">Contribution receipt dates are an assumption (annual ÷ 12). Confirm the billing schedule and the contractor’s payment terms before relying on this.</p>
        </div>
        {hasAssessment || plan.options.some((o) => o.oneTime > 0) ? (
          <label className="flex flex-wrap items-center gap-2 text-sm">Assessment collected in
            <select className="min-h-[44px] rounded-lg border border-[#CFC6B5] bg-white px-2 py-1 text-base" value={assessmentMonth} onChange={(e) => setAssessmentMonth(Number(e.target.value))}>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x} {plan.planYear}</option>)}</select>
            <span className="text-[13px] text-[#6B675F]">Every option is re-sized for this month: the year-end table, its interest and the minimum assessment all follow it.</span>
          </label>
        ) : null}
        <div className="overflow-x-auto rounded-lg border border-[#EFE9DE]">
          <table className="w-full text-sm">
            <thead className="bg-[#FBF9F5] text-left text-[13px] text-[#6B675F]">
              <tr><th className="sticky left-0 bg-[#FBF9F5] px-3 py-2">Month</th><th className="px-3 py-2 text-right">Beginning cash</th>{hasAssessment && <th className="px-3 py-2 text-right">Assessment</th>}<th className="px-3 py-2 text-right">Projects paid</th><th className="px-3 py-2 text-right">Low point</th><th className="px-3 py-2 text-right">Contribution</th><th className="px-3 py-2 text-right">Interest</th><th className="px-3 py-2 text-right">Month-end cash</th><th className="px-3 py-2 text-right">vs floor</th></tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const low = Math.min(r.low, r.end);
                return (
                  <tr key={r.label} className={`border-t border-[#F3EFE7] align-top tabular-nums ${r.below ? 'bg-[#FBF1EE]' : ''}`}>
                    <td className={`sticky left-0 whitespace-nowrap px-3 py-2 font-semibold ${r.below ? 'bg-[#FBF1EE]' : 'bg-white'}`}>{r.label}</td>
                    <td className="px-3 py-2 text-right">{usd(r.start)}</td>
                    {hasAssessment && <td className="px-3 py-2 text-right">{r.assessment ? `+${usd(r.assessment)}` : '—'}</td>}
                    <td className="px-3 py-2 text-right">{r.spend ? <>−{usd(r.spend)}<span className="block text-[13px] text-[#6B675F]">{r.items.map((x) => `${x.name}${x.known ? '' : ' (month assumed)'}`).join(', ')}</span></> : '—'}</td>
                    <td className={`px-3 py-2 text-right ${r.below ? 'font-semibold text-[#8E3A28]' : ''}`}>{usd(r.low)}</td>
                    <td className="px-3 py-2 text-right">+{usd(r.contribution)}</td>
                    <td className="px-3 py-2 text-right">+{usd(r.interest)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{usd(r.end)}</td>
                    <td className={`px-3 py-2 text-right ${r.below ? 'text-[#8E3A28]' : 'text-[#2F5D45]'}`}>{low - m.floor >= 0 ? '+' : ''}{usd(low - m.floor)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="button" onClick={() => setAll(!all)} className="min-h-[44px] text-sm font-semibold text-[#7A5C2E] hover:underline">{all ? 'Show the first 12 months' : 'Show all 24 months'}</button>
      </div>
    </section>
  );
}

function Head({ n, title, right }: { n: number; title: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE9DE] px-4 py-4 sm:px-6">
      <h2 className={`flex items-start gap-3 ${T.card}`}><span aria-label={`Question ${n}`} className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B1B2B] font-sans text-sm text-white">{n}</span>{title}</h2>
      {right}
    </div>
  );
}

function FiveYear({ plan, scenario }: { plan: ReservePlan; scenario: string }) {
  const b = plan.baseline;
  const five = b.fiveYear;
  const last5 = plan.planYear + 4;
  return (
    <section className="rounded-xl border border-[#E4DDD0] bg-white">
      <Head n={2} title="Can we afford everything planned over the next 5 years?" right={<span className="text-[13px] text-[#6B675F]">{scenario} · current contribution {usd(plan.currentContribution)} a year</span>} />
      <div className="space-y-4 p-4 sm:p-6">
        <p className={`text-base font-semibold ${five.passes ? 'text-[#2F5D45]' : 'text-[#8E3A28]'}`}>
          {five.passes
            ? `Yes. Every year from ${plan.planYear} to ${last5} closes at or above the ${usd(plan.floor)} floor; the lowest is ${usd(five.minBalance)} in ${five.worstYear}.`
            : `No. At the current contribution the reserve first closes below the floor in ${five.firstShort}. The worst year is ${five.worstYear}, closing at ${usd(five.minBalance)}: ${usd(five.gap)} below the ${usd(plan.floor)} floor.`}
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fig k="Worst year (next 5)" v={String(five.worstYear ?? '—')} />
          <Fig k="Lowest closing balance" v={usd(five.minBalance)} red={!five.passes} />
          <Fig k="Funding gap to the floor" v={five.gap ? usd(five.gap) : 'None'} red={five.gap > 0} />
          <Fig k={`Spending ${plan.planYear}–${last5}`} v={usd(five.spend)} />
        </div>
        {!b.check.passes && b.check.worstYear !== five.worstYear && (
          <p className="text-sm text-[#55534E]">Over 30 years the worst year is {b.check.worstYear}, closing at {usd(b.check.minBalance)} ({usd(b.check.gap)} below the floor).</p>
        )}
        <Recon rows={b.rows} floor={plan.floor} show={5} />
      </div>
    </section>
  );
}

function Options({ plan, monthly, timing, approval, scenario }: { plan: ReservePlan; monthly: (rows: YearRow[]) => MonthlyCheck; timing: MonthTiming; approval: Approval; scenario: string }) {
  const last = plan.planYear + plan.years - 1;
  const rows = fundingComparison(plan, monthly, approval);
  const yearEndOnly = rows.filter((x) => x.status === 'year_end_only');
  return (
    <section className="rounded-xl border border-[#E4DDD0] bg-white">
      <Head n={3} title="What keeps every year-end at or above the floor?" right={<span className="text-[13px] text-[#6B675F]">{scenario}</span>} />
      <div className="space-y-4 p-4 sm:p-6">
        <p className="text-sm text-[#55534E]">Every way of paying, side by side. Each was checked by rerunning the same projection with it in place, {plan.planYear} through {last}, and month by month for the next 24 months. Options for the board to weigh, not recommendations.</p>
        <ComparisonTable rows={rows} floor={plan.floor} />
        {yearEndOnly.length > 0 && (
          <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3 text-sm sm:text-base">
            <p className="font-semibold text-[#0B1B2B]">{yearEndOnly.length === 1 ? `“${yearEndOnly[0].option}” keeps` : `${yearEndOnly.length} options keep`} every year end above the floor, but cash drops below it during the year.</p>
            <p className="mt-1 text-sm text-[#55534E]">The reserve policy says the floor applies at all times. {yearEndOnly.length === 1 ? 'That option needs' : 'Those options need'} the money in hand before the project is paid, or bridge financing.{approval.borrowing?.startsWith('Member approval required') ? ` ${approval.borrowing}` : ''}</p>
          </div>
        )}
        {plan.baseline.check.passes ? (
          <p className="text-sm sm:text-base">Nothing extra is needed for year ends: at the current contribution every year from {plan.planYear} to {last} closes at or above the floor.</p>
        ) : (
          <>
            {plan.firstYearGap > 0 && (
              <div className="rounded-lg border-l-4 border-[#8E3A28] bg-[#FBF1EE] px-4 py-3 text-sm">
                <p className="font-semibold">{plan.planYear} alone is {usd(plan.firstYearGap)} short of the floor.</p>
                <p className="mt-1 text-[#55534E]">That money has to exist in {plan.planYear}. A contribution increase only helps if it is collected that same year, so raising contributions alone means a very large increase that then continues every year. An assessment, deferring work, or a mix closes the first-year gap without that.</p>
              </div>
            )}
            <h3 className="pt-2 font-br-serif text-lg font-semibold text-[#0B1B2B]">Each option in detail</h3>
            <div className="grid gap-4 lg:grid-cols-2">{plan.options.map((o) => <OptionCard key={o.id} o={o} plan={plan} row={rows.find((x) => x.id === o.id)} timing={timing} approval={approval} />)}</div>
          </>
        )}
      </div>
    </section>
  );
}

const STATUS_TONE: Record<ComparisonRow['status'], 'green' | 'amber' | 'red'> = { within: 'green', year_end_only: 'amber', below: 'red' };

/**
 * Option · Cost per membership · Lowest annual close · Lowest cash within a month · Approval needed · Timing status.
 * The two lows measure different things over different spans, so each has its own column and its span in the header.
 * A table from tablet up (first column pinned if it scrolls), cards with the same fields on a phone.
 */
function ComparisonTable({ rows, floor: floorCents }: { rows: ComparisonRow[]; floor: number }) {
  const h = rows[0];
  const money = (c: number | null) => <span className={`whitespace-nowrap font-semibold ${c != null && c < floorCents ? 'text-[#8E3A28]' : ''}`}>{usd(c)}</span>;
  const annual = (x: ComparisonRow) => <>{money(x.annualLow)}{x.annualLowYear != null && <span className="block text-[13px] text-[#6B675F]">Year-end {x.annualLowYear}</span>}</>;
  const month = (x: ComparisonRow) => <>{money(x.monthLow)}{x.monthLowWhen && <span className="block text-[13px] text-[#6B675F]">{x.monthLowWhen}</span>}</>;
  const approvals = (x: ComparisonRow) => (
    <ul className="space-y-1.5">
      {x.approvals.map((a) => (
        <li key={a.label}>
          <span className={a.label === FUNDING_TO_CONFIRM ? 'font-semibold text-[#7A4F00]' : ''}>{a.label}</span>
          {a.cite && <span className="block text-[13px] text-[#6B675F]">{a.cite}</span>}
          {a.why && <span className="block text-[13px] text-[#6B675F]">{a.why}</span>}
        </li>
      ))}
    </ul>
  );
  const status = (x: ComparisonRow) => (
    <div>
      <Badge tone={STATUS_TONE[x.status]}>{x.statusLabel}</Badge>
      <p className={`mt-1 text-[13px] ${x.status === 'within' ? 'text-[#2F5D45]' : 'text-[#7A4F00]'}`}>{x.statusText}</p>
      {!x.timingResolved && <p className="mt-1 text-[13px] text-[#6B675F]">Some payment months assumed: see question 4.</p>}
    </div>
  );
  const accent = (x: ComparisonRow) => (x.status === 'year_end_only' ? 'bg-[#FFFBF2]' : 'bg-white');
  return (
    <>
      <div className="hidden overflow-x-auto rounded-lg border border-[#EFE9DE] md:block">
        <table className="w-full min-w-[56rem] text-left text-[15px]">
          <thead className="bg-[#FBF9F5] text-[13px] text-[#55534E]">
            <tr>
              <th className="sticky left-0 bg-[#FBF9F5] px-4 py-2.5 font-semibold">Option</th>
              <th className="px-4 py-2.5 font-semibold">Cost per membership</th>
              <th className="px-4 py-2.5 text-right font-semibold">Lowest annual close{h && <span className="block font-normal">{h.annualHorizon}</span>}</th>
              <th className="px-4 py-2.5 text-right font-semibold">Lowest cash within a month{h && <span className="block font-normal">{h.monthHorizon}</span>}</th>
              <th className="px-4 py-2.5 font-semibold">Approval needed</th>
              <th className="px-4 py-2.5 font-semibold">Timing status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id} className={`border-t border-[#EFE9DE] align-top ${accent(x)}`}>
                <td className={`sticky left-0 px-4 py-3 font-semibold text-[#0B1B2B] ${accent(x)} ${x.status === 'year_end_only' ? 'border-l-4 border-l-[#C9962E]' : 'border-l-4 border-l-transparent'}`}>{x.option}</td>
                <td className="px-4 py-3 tabular-nums">{x.memberCost}</td>
                <td className="px-4 py-3 text-right tabular-nums">{annual(x)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{month(x)}</td>
                <td className="px-4 py-3">{approvals(x)}</td>
                <td className="px-4 py-3">{status(x)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-3 md:hidden">
        {rows.map((x) => (
          <li key={x.id} className={`rounded-lg border p-4 ${x.status === 'year_end_only' ? 'border-[#F1DDB0] border-l-4 border-l-[#C9962E] bg-[#FFFBF2]' : 'border-[#EFE9DE]'}`}>
            <p className="font-semibold text-[#0B1B2B]">{x.option}</p>
            <dl className="mt-2 space-y-2 text-[15px]">
              <div><dt className="text-[13px] text-[#6B675F]">Cost per membership</dt><dd className="tabular-nums">{x.memberCost}</dd></div>
              <div><dt className="text-[13px] text-[#6B675F]">Lowest annual close, {x.annualHorizon}</dt><dd className="tabular-nums">{annual(x)}</dd></div>
              <div><dt className="text-[13px] text-[#6B675F]">Lowest cash within a month, {x.monthHorizon}</dt><dd className="tabular-nums">{month(x)}</dd></div>
              <div><dt className="text-[13px] text-[#6B675F]">Approval needed</dt><dd>{approvals(x)}</dd></div>
              <div><dt className="text-[13px] text-[#6B675F]">Timing status</dt><dd>{status(x)}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * One way of paying, expanded. Its result is the comparison row's verdict (reserveView optionVerdict): the
 * same sentences the table's status and Ask are built from, so the card can never contradict them.
 */
function OptionCard({ o, plan, row, timing, approval }: { o: PlanOption; plan: ReservePlan; row?: ComparisonRow; timing: MonthTiming; approval: Approval }) {
  const [open, setOpen] = useState(false);
  // The collection month chosen in question 4 against the first project this option actually pays.
  const when = o.oneTime > 0 ? assessmentTiming(o.rows, timing) : null;
  const summary = o.id === 'assessment' ? assessmentOnlySummary(o.oneTime, o.firstYearContribution, o.rows, timing) : o.summary;
  return (
    <div className="rounded-lg border border-[#E4DDD0] p-4 text-sm">
      <p className="font-semibold text-[#0B1B2B]">{o.title}</p>
      <p className="mt-1">{summary}</p>
      <div className="mt-3 space-y-1">
        {o.oneTime > 0 && <Row k="One-time assessment" v={`${usd(o.oneTime)}${o.oneTimePerUnit != null ? ` (${usd(o.oneTimePerUnit)} per membership)` : ''}`} />}
        <Row k={`Contribution ${plan.planYear}`} v={usd(o.firstYearContribution)} />
        <Row k={`Contribution from ${plan.planYear + 1}`} v={`${usd(o.laterContribution)}${o.increasePerUnitPerYear != null ? ` (+${usd(o.increasePerUnitPerYear)} per membership a year)` : ''}`} />
        {o.deferred.map((x) => <Row key={x.name} k={`Deferred: ${x.name}`} v={`${x.from} → ${x.to}`} />)}
        <Row k="Starting cash" v={`${usd(plan.startCash)} on Jan 1, ${plan.planYear}`} />
        <Row k="First contribution" v={`January ${plan.planYear}`} />
        {when && <Row k="Assessment collected" v={when.collect} />}
        {when?.modeled && <Row k="First modeled payment" v={`${when.modeled.label}: ${when.modeled.name}, month assumed`} />}
        {when?.first && <Row k={when.modeled ? 'First confirmed payment month' : 'First payment'} v={`${when.first.label}: ${when.first.name}${!when.modeled && when.beforeFirst === false ? ' (before the assessment arrives)' : ''}`} />}
      </div>
      {o.oneTime > 0 && <p className="mt-2 rounded-md bg-[#FFF8EC] px-3 py-2 text-[13px] text-[#8A5A00]">{approval.assessment ?? ASSESSMENT_FALLBACK}</p>}
      {row && (() => {
        const [lead, ...restSentences] = row.verdict.split(/(?<=\.)\s+/);
        const tone = row.status === 'within' ? 'bg-[#EEF4EF] text-[#2F5D45]' : row.status === 'year_end_only' ? 'bg-[#FFF8EC] text-[#7A4F00]' : 'bg-[#FBF1EE] text-[#8E3A28]';
        return (
          <div className={`mt-3 rounded-md px-3 py-2 text-[13px] ${tone}`}>
            <p><b>{lead}</b> {restSentences.join(' ')}{row.status === 'year_end_only' && approval.borrowing?.startsWith('Member approval required') ? ` ${approval.borrowing}` : ''}</p>
            <p className="mt-1 tabular-nums text-[#55534E]">Lowest annual close {usd(row.annualLow)}{row.annualLowYear != null ? ` (${row.annualLowYear})` : ''} · Lowest cash within a month {usd(row.monthLow)}{row.monthLowWhen ? ` (${row.monthLowWhen})` : ''}</p>
          </div>
        );
      })()}
      <button type="button" onClick={() => setOpen(!open)} className="mt-1 min-h-[44px] text-sm font-semibold text-[#7A5C2E] hover:underline">{open ? 'Hide the year-by-year check' : 'Show the year-by-year check'}</button>
      {open && <div className="mt-2"><Recon rows={o.rows} floor={plan.floor} show={plan.years} compact /></div>}
    </div>
  );
}

/** Year-by-year reconciliation: beginning cash + assessment + contributions + interest − spending = closing cash, vs the floor. */
export function Recon({ rows, floor, show = 5, compact }: { rows: YearRow[]; floor: number; show?: number; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const list = all ? rows : rows.slice(0, show);
  const hasOneTime = rows.some((r) => r.oneTime);
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-[#EFE9DE]">
        <table className={`w-full ${compact ? 'text-[13px]' : 'text-sm'}`}>
          <thead className="bg-[#FBF9F5] text-left text-[13px] text-[#6B675F]">
            <tr>
              <th className="sticky left-0 bg-[#FBF9F5] px-3 py-2">Year</th><th className="px-3 py-2 text-right">Beginning cash</th>
              {hasOneTime && <th className="px-3 py-2 text-right">Assessment</th>}
              <th className="px-3 py-2 text-right">Contributions</th><th className="px-3 py-2 text-right">Interest</th>
              <th className="px-3 py-2 text-right">Spending</th>{!compact && <th className="px-3 py-2">Projects</th>}
              <th className="px-3 py-2 text-right">Closing cash</th><th className="px-3 py-2 text-right">vs floor</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const below = r.end < floor;
              return (
                <tr key={r.year} className={`border-t border-[#F3EFE7] align-top tabular-nums ${below ? 'bg-[#FBF1EE]' : ''}`}>
                  <td className={`sticky left-0 px-3 py-2 font-semibold ${below ? 'bg-[#FBF1EE]' : 'bg-white'}`}>{r.year}</td>
                  <td className="px-3 py-2 text-right">{usd(r.start)}</td>
                  {hasOneTime && <td className="px-3 py-2 text-right">{r.oneTime ? `+${usd(r.oneTime)}` : '—'}</td>}
                  <td className="px-3 py-2 text-right">+{usd(r.contribution)}</td>
                  <td className="px-3 py-2 text-right">+{usd(r.interest)}</td>
                  <td className="px-3 py-2 text-right">{r.spend ? `−${usd(r.spend)}` : '—'}</td>
                  {!compact && <td className="px-3 py-2 text-[13px] text-[#55534E]">{r.spends.map((x) => <div key={x.name} title={x.basis}>{x.name}: {usd(x.cents)}<span className="text-[#6B675F]"> · {x.basis}</span></div>)}</td>}
                  <td className={`px-3 py-2 text-right font-semibold ${below ? 'text-[#8E3A28]' : ''}`}>{usd(r.end)}</td>
                  <td className={`px-3 py-2 text-right ${below ? 'text-[#8E3A28]' : 'text-[#2F5D45]'}`}>{r.end - floor >= 0 ? '+' : ''}{usd(r.end - floor)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > show && <button type="button" onClick={() => setAll(!all)} className="mt-1 min-h-[44px] text-sm font-semibold text-[#7A5C2E] hover:underline">{all ? `Show the first ${show} years` : `Show all ${rows.length} years`}</button>}
    </div>
  );
}

const Fig = ({ k, v, red }: { k: string; v: string; red?: boolean }) => (
  <div className="rounded-lg bg-[#FBF9F5] p-3"><p className="text-[13px] text-[#6B675F]">{k}</p><p className={`font-br-serif text-xl font-semibold tabular-nums ${red ? 'text-[#8E3A28]' : ''}`}>{v}</p></div>
);
const Row = ({ k, v, red, bold }: { k: string; v: string; red?: boolean; bold?: boolean }) => <div className="flex justify-between gap-3"><span className="text-[#55534E]">{k}</span><span className={`tabular-nums ${bold ? 'font-semibold' : ''} ${red ? 'text-[#8E3A28]' : ''}`}>{v}</span></div>;

export function ReserveSettingsForm({ s }: { s: any }) {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ reserve: d(s?.reserve_cents), committed: d(s?.committed_cents), contribution: d(s?.annual_contribution_cents), floor: d(s?.floor_cents), inflation_pct: String(s?.inflation_pct ?? 3), interest_pct: String(s?.interest_pct ?? 1), member_units: String(s?.member_units ?? '') });
  const fields: [keyof typeof f, string][] = [['reserve', 'Reserve cash ($)'], ['committed', 'Already committed ($)'], ['contribution', 'Annual contribution ($)'], ['floor', 'Minimum balance / floor ($)'], ['inflation_pct', 'Construction inflation (%)'], ['interest_pct', 'Interest earned (%)'], ['member_units', 'Membership units']];
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{fields.map(([k, l]) => <Field key={k} label={l}><input className={inputCls} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>)}</div>
      <Button className="mt-3" busy={!!busy} onClick={() => run('reserve_settings', f)}>Save &amp; re-project</Button>
      <ErrorLine error={error} />
    </div>
  );
}

export function ComponentEditor({ c }: { c: any | null }) {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: c?.name ?? '', category: c?.category ?? 'facility', install_year: String(c?.install_year ?? new Date().getFullYear()), useful_life: String(c?.useful_life ?? 15), remaining_life_override: c?.remaining_life_override == null ? '' : String(c.remaining_life_override), cost: d(c?.cost_cents), condition: c?.condition ?? 'fair', cost_source: c?.cost_source ?? '', notes: c?.notes ?? '' });
  if (!open) return <button onClick={() => setOpen(true)} className="min-h-[44px] px-1 text-sm font-semibold text-[#7A5C2E] hover:underline">{c ? 'Edit' : '+ Add component'}</button>;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
      <div className="w-full max-w-lg rounded-xl bg-white p-4 sm:p-6 text-left shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p className="mb-3 font-br-serif text-lg font-semibold">{c ? 'Edit component' : 'Add a component'}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
          <Field label="Area"><select className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{['tennis', 'aquatics', 'clubhouse', 'grounds', 'golf', 'marina', 'facility'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Condition"><select className={inputCls} value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>{['good', 'fair', 'poor', 'critical'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Year installed"><input className={inputCls} value={f.install_year} onChange={(e) => setF({ ...f, install_year: e.target.value })} /></Field>
          <Field label="Useful life (years)"><input className={inputCls} value={f.useful_life} onChange={(e) => setF({ ...f, useful_life: e.target.value })} /></Field>
          <Field label="Years left, from an inspection" hint="Blank uses install year + life. 0 means an inspection says replace now."><input className={inputCls} value={f.remaining_life_override} onChange={(e) => setF({ ...f, remaining_life_override: e.target.value })} /></Field>
          <Field label="Replacement cost today ($)"><input className={inputCls} value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Cost source"><input className={inputCls} value={f.cost_source} onChange={(e) => setF({ ...f, cost_source: e.target.value })} placeholder="Contractor quote, 2026 reserve study…" /></Field></div>
        </div>
        <div className="mt-4 flex justify-between">
          <div className="flex gap-2"><Button busy={busy === 'component_save'} onClick={async () => { if (await run('component_save', { id: c?.id, ...f })) setOpen(false); }}>Save</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
          {c && <Button kind="danger" busy={busy === 'del'} onClick={async () => { if (await run('component_save', { id: c.id, delete: true }, { key: 'del' })) setOpen(false); }}>Remove</Button>}
        </div>
        <ErrorLine error={error} />
      </div>
    </div>
  );
}
