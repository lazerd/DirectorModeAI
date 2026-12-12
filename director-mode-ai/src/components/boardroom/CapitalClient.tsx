'use client';

import { useState, type ReactNode } from 'react';
import { MONTHS, assessmentOnlySummary, assessmentTiming, monthlyProjection, type MonthlyCheck, type MonthTiming, type PlanOption, type ReservePlan, type YearRow } from '@/lib/boardroom/reserve';
import { Button, ErrorLine, Field, inputCls, usd, useAct } from './ui';

const d = (c: number | null | undefined) => (c == null ? '' : String(c / 100));

type Comp = { id: string; name: string; cost_cents: number };

/** Guess which planned component a quote is for, so the same work isn't counted twice. Mirrors guessQuoteComponent in reserve.ts. */
function guess(cs: Comp[], quoteCents: number): string {
  const same = cs.filter((c) => c.cost_cents === quoteCents);
  return same.length === 1 ? same[0].id : '';
}

export type Known = Record<string, { year: number; month: number; source: string }>;
/** Who must approve each way of paying, from the club's rules (memberApprovalNote). Null: no rule on file. */
export type Approval = { assessment: string | null; borrowing: string | null };
const ASSESSMENT_FALLBACK = 'Check the bylaws first: no rule on assessments is on file, and many clubs need a member vote for one.';
type Settings = { reserve_cents: number; committed_cents: number; floor_cents: number; annual_contribution_cents: number; inflation_pct: number; interest_pct: number };
const monthValue = (m?: { year: number; month: number } | null) => (m ? `${m.year}-${String(m.month).padStart(2, '0')}` : '');

/**
 * The whole Capital & Reserves screen for one scenario at a time. "Saved plan" is the club's
 * settings and components; "With this quote" reruns the same projection with the quote in it.
 * The toggle switches every tile, the chart and every table together, so the page never shows
 * two scenarios side by side unlabelled. Question 1's quote result ("If you paid this quote today")
 * only shows under "With this quote"; the saved plan has no quote in it. The quote's payment month and
 * year travel inside the plan (reserve.ts), so the year-end table, chart, tiles and months all agree.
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
  const [view, setView] = useState<'saved' | 'quote'>('saved');
  const [assessmentMonth, setAssessmentMonth] = useState(1);
  const withQuote = view === 'quote' && !!r?.plan;
  const plan: ReservePlan = withQuote ? r.plan : base;
  const qCents = Math.round(Number(f.quote.replace(/[$,]/g, '')) * 100) || 0;
  const quoteName = r?.plan?.quoteComponent ? `for ${r.plan.quoteComponent}` : 'as new work';
  const paidLabel = (p?: { year: number; month: number } | null) => (p ? `paid ${MONTHS[p.month - 1]} ${p.year}` : 'payment month not entered');
  const scenario = withQuote ? `With this quote: ${usd(r.plan.quote?.cents)} ${quoteName}, ${paidLabel(r.pay)}` : 'Saved plan';
  // The inputs behind the result on screen; if the form has changed since, say so rather than mix the two.
  const [ranWith, setRanWith] = useState<typeof f | null>(null);
  const stale = !!r && !!ranWith && (ranWith.quote !== f.quote || ranWith.component_id !== f.component_id || ranWith.pay_month !== f.pay_month || ranWith.months !== f.months);

  // A quote carries its own payment date inside the plan (reserve.ts); these are the club's notes for everything else.
  const timing: MonthTiming = {
    assessmentMonth,
    paymentMonths: Object.fromEntries(Object.entries(known).map(([id, m]) => [id, { year: m.year, month: m.month }])),
  };
  const monthly = (rows: YearRow[]) => monthlyProjection(rows, settings, plan.startCash, timing);
  const m = monthly(plan.baseline.rows);
  const check = plan.baseline.check;

  async function runQuote() {
    const x = await run('scenario', f, { refresh: false });
    if (x) { setR(x); setRanWith(f); setView('quote'); }
  }

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DDD0] bg-white/95 px-4 py-3 backdrop-blur">
        <p className="text-sm"><span className="text-[#7A766C]">Showing</span> <b>{scenario}</b>{withQuote ? '' : r?.plan ? '' : '. Run a quote below to compare.'}</p>
        {r?.plan && (
          <div className="flex rounded-lg bg-[#F1EEE8] p-1 text-sm font-semibold" role="tablist">
            <button role="tab" aria-selected={!withQuote} onClick={() => setView('saved')} className={`rounded-md px-3 py-1.5 ${!withQuote ? 'bg-[#0B1B2B] text-white' : ''}`}>Saved plan</button>
            <button role="tab" aria-selected={withQuote} onClick={() => setView('quote')} className={`rounded-md px-3 py-1.5 ${withQuote ? 'bg-[#0B1B2B] text-white' : ''}`}>With this quote</button>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Reserve cash, after commitments" value={usd(settings.reserve_cents - settings.committed_cents)} hint={`${usd(settings.reserve_cents)} less ${usd(settings.committed_cents)} committed. Today, before any project.`} />
        <Stat label="Lowest year-end balance (30 years)" value={usd(check.minBalance)} hint={`${check.worstYear}${check.gap ? `: ${usd(check.gap)} below the ${usd(plan.floor)} floor` : ''}`} tone={check.gap > 0 ? 'red' : undefined} tag={withQuote ? 'With this quote' : 'Saved plan'} />
        <Stat label="First year-end below the floor" value={check.firstShort ? String(check.firstShort) : 'None in 30 years'} hint={check.yearsBelow ? `${check.yearsBelow} year-end${check.yearsBelow === 1 ? '' : 's'} below the floor${plan.firstYearGap ? `; ${plan.planYear} alone is ${usd(plan.firstYearGap)} short` : ''}` : `Floor ${usd(plan.floor)}`} tone={check.firstShort ? 'red' : undefined} tag={withQuote ? 'With this quote' : 'Saved plan'} />
        <Stat label="Lowest point, next 24 months" value={m.lowest ? usd(Math.min(m.lowest.low, m.lowest.end)) : '—'} hint={m.lowest ? `${m.lowest.label}${m.below.length ? `: ${m.below.length} month${m.below.length === 1 ? '' : 's'} below the floor` : ', above the floor'}${m.resolved ? '' : '. Timing partly assumed'}` : ''} tone={m.below.length ? 'red' : undefined} tag={withQuote ? 'With this quote' : 'Saved plan'} />
        <Stat label="Percent funded" value={percentFunded != null ? `${Math.round(percentFunded * 100)}%` : '—'} hint={percentFundedHint} />
      </div>

      <Chart plan={plan} settings={settings} label={withQuote ? 'with this quote' : 'saved plan'} />

      <section className="rounded-xl border border-[#E4DDD0] bg-white">
        <Head n={1} title="Can we afford this one project today?" />
        <div className="grid gap-5 p-5 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Project quote ($)"><input className={inputCls} value={f.quote} onChange={(e) => { const q = e.target.value; const id = guess(components, Math.round(Number(q.replace(/[$,]/g, '')) * 100) || 0) || f.component_id; setF({ ...f, quote: q, component_id: id }); }} /></Field>
              <Field label="Collect over (months)"><input className={inputCls} value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></Field>
            </div>
            <Field label="Is this work already in the plan?" hint="Pick the component it replaces so it is counted once, not twice.">
              <select className={inputCls} value={f.component_id} onChange={(e) => setF({ ...f, component_id: e.target.value, pay_month: f.pay_month || monthValue(known[e.target.value]) })}>
                <option value="">No, it’s new work on top of the plan</option>
                {components.map((c) => <option key={c.id} value={c.id}>{c.name} (estimate {usd(c.cost_cents)})</option>)}
              </select>
            </Field>
            <Field label="When is the contractor paid?" hint={`From the quote or motion. The whole payment is charged in that month and year; if that’s a different year from the component’s scheduled replacement, the replacement moves with it. Leave blank if not known: it is then charged in ${base.planYear} and the month-by-month check assumes January, the most cautious case.`}>
              <input type="month" className={inputCls} value={f.pay_month} onChange={(e) => setF({ ...f, pay_month: e.target.value })} />
            </Field>
            <Button busy={!!busy} disabled={!qCents} onClick={runQuote}>Run the numbers</Button>
            <ErrorLine error={error} />
          </div>
          <div className="lg:col-span-3">
            {!r ? <p className="text-sm text-[#5C5A55]">Enter a quote and run the numbers. This answer is cash only: what’s left today if the club pays for this one project, before any new contributions and ignoring the rest of the schedule. The whole page then switches to “With this quote”, and the toggle at the top switches back.</p> : !withQuote ? (
              <div className="rounded-lg border border-dashed border-[#D9D1C2] p-4 text-sm text-[#5C5A55]">
                <p className="font-semibold text-[#0B1B2B]">The saved plan has no quote in it.</p>
                <p className="mt-1">Your {usd(r.plan?.quote?.cents ?? qCents)} quote result is under “With this quote” at the top. Switch back to see it, or run the numbers again.</p>
              </div>
            ) : (
              <div className="space-y-1.5 rounded-lg bg-[#FBF9F5] p-4 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#7A5C2E]">If you paid this quote today</p>
                <p className="pb-1 text-[11px] text-[#7A766C]">From today’s cash, before any new contributions. The rest of the page follows the payment date{r.pay ? ` (${MONTHS[r.pay.month - 1]} ${r.pay.year})` : ''}.</p>
                {stale && <p className="rounded-md bg-[#FFFBF2] px-2 py-1 text-xs font-semibold text-[#8A5A00]">The inputs have changed since this was run. Run the numbers again to update the page.</p>}
                <Row k="Reserve cash after commitments" v={usd(r.cashAfterCommitments)} />
                <Row k="Less this project" v={`−${usd(r.plan?.quote?.cents ?? qCents)}`} />
                <Row k="Left after paying for it" v={usd(r.cashAfterProject)} red={r.cashAfterProject < 0} bold />
                <Row k="Board’s floor" v={usd(base.floor)} />
                <Row k={r.gap > 0 ? 'Short of the floor by' : 'Above the floor by'} v={usd(r.gap > 0 ? r.gap : r.cashAfterProject - base.floor)} red={r.gap > 0} bold />
                {r.gap > 0 && r.oneTimePerUnit != null && (
                  <div className="mt-2 rounded-md bg-white p-3 ring-1 ring-[#EFE9DE]">
                    <p className="text-xs font-semibold text-[#7A5C2E]">To close this gap with a member assessment</p>
                    <p className="mt-1"><b>{usd(r.oneTimePerUnit)}</b> per membership once, or <b>{usd(r.monthlyPerUnit)}</b> a month for {f.months} months.</p>
                    <p className="mt-1 text-xs text-[#8A5A00]">{approval.assessment ?? ASSESSMENT_FALLBACK}</p>
                  </div>
                )}
                <p className="pt-1 text-[11px] text-[#7A766C]">{r.plan?.quoteComponent ? `Counted once: this quote replaces the ${r.plan.quoteComponent} estimate in the plan.` : 'Not linked to a planned component, so it is added on top of the scheduled work.'}</p>
                {r.notes?.map((n: string, i: number) => <p key={i} className="text-[11px] text-[#7A766C]">{n}</p>)}
              </div>
            )}
          </div>
        </div>
      </section>

      <FiveYear plan={plan} scenario={withQuote ? 'With this quote' : 'Saved plan'} />
      <Options plan={plan} monthly={monthly} timing={timing} approval={approval} />
      <Monthly m={m} plan={plan} scenario={withQuote ? 'With this quote' : 'Saved plan'} assessmentMonth={assessmentMonth} setAssessmentMonth={setAssessmentMonth} />

      <details className="rounded-xl border border-[#E4DDD0] bg-white p-5 text-sm text-[#5C5A55]">
        <summary className="cursor-pointer font-semibold text-[#0B1B2B]">Assumptions behind every number on this page</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5">{plan.assumptions.map((a, i) => <li key={i}>{a}</li>)}{m.notes.map((a, i) => <li key={`m${i}`}>{a}</li>)}</ul>
      </details>
    </div>
  );
}

function Stat({ label, value, hint, tone, tag }: { label: string; value: string; hint?: string; tone?: 'red'; tag?: string }) {
  return (
    <div className="rounded-xl border border-[#E4DDD0] bg-white p-4">
      <p className="text-xs text-[#7A766C]">{label}{tag && <span className="ml-1 rounded bg-[#F1EEE8] px-1.5 py-0.5 text-[10px] font-semibold text-[#5C5A55]">{tag}</span>}</p>
      <p className={`mt-1 font-br-serif text-2xl font-semibold tabular-nums ${tone === 'red' ? 'text-[#A24936]' : ''}`}>{value}</p>
      {hint && <p className="text-[11px] text-[#8A857B]">{hint}</p>}
    </div>
  );
}

function Chart({ plan, settings, label }: { plan: ReservePlan; settings: Settings; label: string }) {
  const rows = plan.baseline.rows.slice(0, 20);
  const check = plan.baseline.check;
  const max = Math.max(1, plan.floor, ...rows.map((r) => Math.max(r.start, r.end, r.spend)));
  const minEnd = Math.min(0, ...rows.map((r) => r.end));
  const range = max - minEnd;
  return (
    <section className="rounded-xl border border-[#E4DDD0] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE9DE] px-5 py-3.5">
        <h2 className="font-br-serif text-[17px] font-semibold text-[#0B1B2B]">Reserve balance at each year end, {plan.planYear}–{plan.planYear + rows.length - 1} · {label}</h2>
        <span className="text-xs text-[#7A766C]">{settings.inflation_pct}% inflation · {settings.interest_pct}% interest · {usd(plan.currentContribution)} a year contribution</span>
      </div>
      <div className="p-5">
        <div className="relative flex h-56 items-end gap-1">
          <div className="absolute inset-x-0 border-t border-dashed border-[#A24936]" style={{ bottom: `${((plan.floor - minEnd) / range) * 100}%` }}><span className="absolute -top-4 right-0 text-[10px] text-[#A24936]">floor {usd(plan.floor)}</span></div>
          {minEnd < 0 && <div className="absolute inset-x-0 border-t border-[#0B1B2B]/30" style={{ bottom: `${((0 - minEnd) / range) * 100}%` }} />}
          {rows.map((r) => {
            const h = (Math.abs(r.end) / range) * 100;
            const b = ((Math.min(r.end, 0) - minEnd) / range) * 100;
            return (
              <div key={r.year} className="relative flex-1" style={{ height: '100%' }} title={`${r.year}: closes ${usd(r.end)}; spending ${usd(r.spend)}${r.items.length ? ` (${r.items.join(', ')})` : ''}`}>
                <div className={`absolute inset-x-0 rounded-t ${r.end < plan.floor ? 'bg-[#C98A7B]' : 'bg-[#0B1B2B]'} ${r.year === check.worstYear ? 'ring-2 ring-[#B08D57]' : ''}`} style={{ bottom: `${b}%`, height: `${Math.max(h, 0.5)}%` }} />
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex gap-1 text-[10px] text-[#7A766C]">{rows.map((r) => <span key={r.year} className="flex-1 text-center">{r.year % 5 === 0 || r.year === rows[0].year ? r.year : ''}</span>)}</div>
        <p className="mt-3 text-sm text-[#5C5A55]">
          Each bar is the closing balance after that year’s scheduled replacements, at the current contribution. Red bars are below the board’s floor; the outlined bar is the lowest year.
          {' '}Worst year: <b>{check.worstYear}</b>, closing at <b>{usd(check.minBalance)}</b>{check.gap ? <>, <b>{usd(check.gap)}</b> below the floor</> : null}. Year ends only: question 4 shows the months in between.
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
      <Head n={4} title="Does the floor hold month by month?" right={<span className="text-xs text-[#7A766C]">{scenario} · next 24 months</span>} />
      <div className="space-y-4 p-5">
        <p className="text-sm text-[#5C5A55]">The reserve policy says the floor applies at all times, and questions 2 and 3 only test year ends. Here the same plan is laid out month by month: contributions arrive as one twelfth of the year each month, each project is paid in its month, and the project is paid before that month’s contribution comes in.</p>
        {lo && (
          <p className={`text-base font-semibold ${m.passes ? 'text-[#3E6B54]' : 'text-[#A24936]'}`}>
            {m.passes
              ? `Yes, on these dates. The lowest point is ${usd(Math.min(lo.low, lo.end))} in ${lo.label}, above the ${usd(m.floor)} floor.`
              : `No. Cash falls to ${usd(Math.min(lo.low, lo.end))} in ${lo.label}, ${usd(m.floor - Math.min(lo.low, lo.end))} below the floor; ${m.below.length} month${m.below.length === 1 ? ' is' : 's are'} below it (${m.below.length > 4 ? `${m.below.slice(0, 3).map((r) => r.label).join(', ')} and ${m.below.length - 3} more` : m.below.map((r) => r.label).join(', ')}).`}
          </p>
        )}
        <div className={`rounded-lg border-l-4 px-4 py-3 text-sm ${m.resolved ? 'border-[#5B7B6A] bg-[#EEF4EF]' : 'border-[#C9962E] bg-[#FFFBF2]'}`}>
          <p className="font-semibold">{m.resolved ? 'Project payment months are known.' : 'Intra-year timing is unresolved.'}</p>
          {m.unresolved.map((u, i) => <p key={i} className="text-xs text-[#5C5A55]">{u}</p>)}
          <p className="text-xs text-[#5C5A55]">Contribution receipt dates are an assumption (annual ÷ 12). Confirm the billing schedule and the contractor’s payment terms before relying on this.</p>
        </div>
        {hasAssessment || plan.options.some((o) => o.oneTime > 0) ? (
          <label className="flex items-center gap-2 text-sm">Assessment collected in
            <select className="rounded-lg border border-[#D9D1C2] bg-white px-2 py-1 text-sm" value={assessmentMonth} onChange={(e) => setAssessmentMonth(Number(e.target.value))}>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x} {plan.planYear}</option>)}</select>
            <span className="text-xs text-[#7A766C]">Used for the options that include an assessment.</span>
          </label>
        ) : null}
        <div className="overflow-x-auto rounded-lg border border-[#EFE9DE]">
          <table className="w-full text-sm">
            <thead className="bg-[#FBF9F5] text-left text-xs text-[#7A766C]">
              <tr><th className="px-3 py-2">Month</th><th className="px-3 py-2 text-right">Beginning cash</th>{hasAssessment && <th className="px-3 py-2 text-right">Assessment</th>}<th className="px-3 py-2 text-right">Projects paid</th><th className="px-3 py-2 text-right">Low point</th><th className="px-3 py-2 text-right">Contribution</th><th className="px-3 py-2 text-right">Interest</th><th className="px-3 py-2 text-right">Month-end cash</th><th className="px-3 py-2 text-right">vs floor</th></tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const low = Math.min(r.low, r.end);
                return (
                  <tr key={r.label} className={`border-t border-[#F3EFE7] align-top tabular-nums ${r.below ? 'bg-[#FBF1EE]' : ''}`}>
                    <td className="px-3 py-1.5 font-semibold">{r.label}</td>
                    <td className="px-3 py-1.5 text-right">{usd(r.start)}</td>
                    {hasAssessment && <td className="px-3 py-1.5 text-right">{r.assessment ? `+${usd(r.assessment)}` : '—'}</td>}
                    <td className="px-3 py-1.5 text-right">{r.spend ? <>−{usd(r.spend)}<span className="block text-[11px] text-[#7A766C]">{r.items.map((x) => `${x.name}${x.known ? '' : ' (month assumed)'}`).join(', ')}</span></> : '—'}</td>
                    <td className={`px-3 py-1.5 text-right ${r.below ? 'font-semibold text-[#A24936]' : ''}`}>{usd(r.low)}</td>
                    <td className="px-3 py-1.5 text-right">+{usd(r.contribution)}</td>
                    <td className="px-3 py-1.5 text-right">+{usd(r.interest)}</td>
                    <td className="px-3 py-1.5 text-right font-semibold">{usd(r.end)}</td>
                    <td className={`px-3 py-1.5 text-right ${r.below ? 'text-[#A24936]' : 'text-[#3E6B54]'}`}>{low - m.floor >= 0 ? '+' : ''}{usd(low - m.floor)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="button" onClick={() => setAll(!all)} className="text-xs font-semibold text-[#7A5C2E]">{all ? 'Show the first 12 months' : 'Show all 24 months'}</button>
      </div>
    </section>
  );
}

function Head({ n, title, right }: { n: number; title: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE9DE] px-5 py-3.5">
      <h2 className="flex items-center gap-3 font-br-serif text-[17px] font-semibold text-[#0B1B2B]"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0B1B2B] text-xs text-white">{n}</span>{title}</h2>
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
      <Head n={2} title="Can we afford everything planned over the next 5 years?" right={<span className="text-xs text-[#7A766C]">{scenario} · current contribution {usd(plan.currentContribution)} a year</span>} />
      <div className="space-y-4 p-5">
        <p className={`text-base font-semibold ${five.passes ? 'text-[#3E6B54]' : 'text-[#A24936]'}`}>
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
          <p className="text-sm text-[#5C5A55]">Over 30 years the worst year is {b.check.worstYear}, closing at {usd(b.check.minBalance)} ({usd(b.check.gap)} below the floor).</p>
        )}
        <Recon rows={b.rows} floor={plan.floor} show={5} />
      </div>
    </section>
  );
}

function Options({ plan, monthly, timing, approval }: { plan: ReservePlan; monthly: (rows: YearRow[]) => MonthlyCheck; timing: MonthTiming; approval: Approval }) {
  const last = plan.planYear + plan.years - 1;
  return (
    <section className="rounded-xl border border-[#E4DDD0] bg-white">
      <Head n={3} title="What keeps every year-end at or above the floor?" />
      <div className="space-y-4 p-5">
        {plan.baseline.check.passes ? (
          <p className="text-sm">Nothing extra is needed: at the current contribution every year from {plan.planYear} to {last} closes at or above the floor.</p>
        ) : (
          <>
            {plan.firstYearGap > 0 && (
              <div className="rounded-lg border-l-4 border-[#A24936] bg-[#FBF1EE] px-4 py-3 text-sm">
                <p className="font-semibold">{plan.planYear} alone is {usd(plan.firstYearGap)} short of the floor.</p>
                <p className="mt-1 text-[#5C5A55]">That money has to exist in {plan.planYear}. A contribution increase only helps if it is collected that same year, so raising contributions alone means a very large increase that then continues every year. An assessment, deferring work, or a mix closes the first-year gap without that.</p>
              </div>
            )}
            <p className="text-sm text-[#5C5A55]">Each option below was checked by running the same projection again with it in place, {plan.planYear} through {last}. Options for the board to weigh, not recommendations.</p>
            <p className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-2 text-sm"><b>These options guarantee year-end balances only.</b> The reserve policy says the floor applies at all times. Each option also shows its month-by-month low for the next 24 months.</p>
            <div className="grid gap-4 lg:grid-cols-2">{plan.options.map((o) => <OptionCard key={o.id} o={o} plan={plan} m={monthly(o.rows)} timing={timing} approval={approval} />)}</div>
          </>
        )}
      </div>
    </section>
  );
}

function OptionCard({ o, plan, m, timing, approval }: { o: PlanOption; plan: ReservePlan; m: MonthlyCheck; timing: MonthTiming; approval: Approval }) {
  const [open, setOpen] = useState(false);
  const last = plan.planYear + plan.years - 1;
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
        {when && <Row k="Assessment collected" v={`${when.collect}${when.first ? `; first payment ${when.first.name}, ${when.first.label}${when.beforeFirst === false ? ' (before the assessment arrives)' : ''}` : ''}`} />}
      </div>
      {o.oneTime > 0 && <p className="mt-2 rounded-md bg-[#FFF8EC] px-3 py-2 text-xs text-[#8A5A00]">{approval.assessment ?? ASSESSMENT_FALLBACK}</p>}
      <p className={`mt-3 rounded-md px-3 py-2 text-xs font-semibold ${o.check.passes ? 'bg-[#EEF4EF] text-[#3E6B54]' : 'bg-[#FBF1EE] text-[#A24936]'}`}>
        {o.check.passes ? `Year ends checked: every year ${plan.planYear}–${last} closes at or above ${usd(plan.floor)}. Lowest: ${usd(o.check.minBalance)} in ${o.check.worstYear}.` : `Still short: lowest ${usd(o.check.minBalance)} in ${o.check.worstYear}.`}
      </p>
      {m.lowest && (
        <p className={`mt-2 rounded-md px-3 py-2 text-xs ${m.passes ? 'bg-[#EEF4EF] text-[#3E6B54]' : 'bg-[#FBF1EE] text-[#A24936]'}`}>
          <b>Year-end only{m.passes ? '' : ': does not hold during the year'}.</b>{' '}
          {m.passes
            ? `Month by month over the next 24 months the lowest point is ${usd(Math.min(m.lowest.low, m.lowest.end))} in ${m.lowest.label}, above the floor.`
            : `Month by month, cash falls to ${usd(Math.min(m.lowest.low, m.lowest.end))} in ${m.lowest.label}, ${usd(m.floor - Math.min(m.lowest.low, m.lowest.end))} below the floor (${m.below.length} month${m.below.length === 1 ? '' : 's'} below). The policy says at all times, so this option needs the money in hand before the project is paid, or bridge financing.${approval.borrowing?.startsWith('Member approval required') ? ` ${approval.borrowing}` : ''}`}
          {!m.resolved && ' Intra-year timing is unresolved: see question 4.'}
        </p>
      )}
      <button type="button" onClick={() => setOpen(!open)} className="mt-2 text-xs font-semibold text-[#7A5C2E]">{open ? 'Hide the year-by-year check' : 'Show the year-by-year check'}</button>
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
        <table className={`w-full ${compact ? 'text-xs' : 'text-sm'}`}>
          <thead className="bg-[#FBF9F5] text-left text-xs text-[#7A766C]">
            <tr>
              <th className="px-3 py-2">Year</th><th className="px-3 py-2 text-right">Beginning cash</th>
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
                  <td className="px-3 py-1.5 font-semibold">{r.year}</td>
                  <td className="px-3 py-1.5 text-right">{usd(r.start)}</td>
                  {hasOneTime && <td className="px-3 py-1.5 text-right">{r.oneTime ? `+${usd(r.oneTime)}` : '—'}</td>}
                  <td className="px-3 py-1.5 text-right">+{usd(r.contribution)}</td>
                  <td className="px-3 py-1.5 text-right">+{usd(r.interest)}</td>
                  <td className="px-3 py-1.5 text-right">{r.spend ? `−${usd(r.spend)}` : '—'}</td>
                  {!compact && <td className="px-3 py-1.5 text-xs text-[#5C5A55]">{r.spends.map((x) => <div key={x.name} title={x.basis}>{x.name}: {usd(x.cents)}<span className="text-[#8A857B]"> · {x.basis}</span></div>)}</td>}
                  <td className={`px-3 py-1.5 text-right font-semibold ${below ? 'text-[#A24936]' : ''}`}>{usd(r.end)}</td>
                  <td className={`px-3 py-1.5 text-right ${below ? 'text-[#A24936]' : 'text-[#3E6B54]'}`}>{r.end - floor >= 0 ? '+' : ''}{usd(r.end - floor)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > show && <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs font-semibold text-[#7A5C2E]">{all ? `Show the first ${show} years` : `Show all ${rows.length} years`}</button>}
    </div>
  );
}

const Fig = ({ k, v, red }: { k: string; v: string; red?: boolean }) => (
  <div className="rounded-lg bg-[#FBF9F5] p-3"><p className="text-xs text-[#7A766C]">{k}</p><p className={`font-br-serif text-xl font-semibold tabular-nums ${red ? 'text-[#A24936]' : ''}`}>{v}</p></div>
);
const Row = ({ k, v, red, bold }: { k: string; v: string; red?: boolean; bold?: boolean }) => <div className="flex justify-between gap-3"><span className="text-[#5C5A55]">{k}</span><span className={`tabular-nums ${bold ? 'font-semibold' : ''} ${red ? 'text-[#A24936]' : ''}`}>{v}</span></div>;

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
  if (!open) return <button onClick={() => setOpen(true)} className="text-xs font-semibold text-[#7A5C2E]">{c ? 'Edit' : '+ Add component'}</button>;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
      <div className="w-full max-w-lg rounded-xl bg-white p-5 text-left shadow-xl" onClick={(e) => e.stopPropagation()}>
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
