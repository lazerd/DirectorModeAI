import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { activeRole, getSession, votingDirectors } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { orgRules, preflightFor, readinessFor, reserveScheduleFor } from '@/lib/boardroom/motions';
import { decisionOf, readinessLine, shortRef, type ReadinessItem, type VoteStep } from '@/lib/boardroom/preflight';
import { fundingScenario } from '@/lib/boardroom/reserve';
import { quorumRequired } from '@/lib/boardroom/rules';
import { AGENDA_KIND, ATTACHMENT_KIND, bidsRequired, paperTitle, dateInTitle, matchMotions, relatedDecisions } from '@/lib/boardroom/packet';
import { sourceSentence } from '@/lib/boardroom/inForce';
import { fmtDate, fmtDateTime, usd } from '@/components/boardroom/kit';
import { AttachPaper, PrintButton, RemovePaper } from '@/components/boardroom/PacketClient';
import { visibleToVisitor } from '@/lib/boardroom/demo/visible';

export const dynamic = 'force-dynamic';

/**
 * The board packet: everything a director needs to prepare for one meeting, assembled from what's
 * already in Boardroom. Executive-session items show only as a title placeholder, and only to people
 * allowed to see executive session; their papers, motions and decisions never appear here.
 * "Download PDF" prints this page with the print stylesheet below (one section per page).
 */

const ROUTE: Record<string, string> = {
  board_meeting: 'The board, by vote at this meeting', delegated: 'Management, within its delegated authority', written_consent: 'The board, by unanimous written consent',
  multiple_steps: 'The board recommends, then the members decide', members: 'The members', committee_recommendation: 'A committee recommends, then the board decides', needs_review: 'Not settled yet: the secretary needs to check the rules',
};

const PRINT_CSS = `
@media print {
  @page { size: letter; margin: 16mm 16mm 18mm; }
  html, body { background: #fff !important; }
  aside, [data-print-hide], .print\\:hidden { display: none !important; }
  [data-app-content] { padding-left: 0 !important; }
  main { max-width: none !important; padding: 0 !important; }
  .pk-section { break-before: page; box-shadow: none !important; border: 0 !important; padding: 0 !important; }
  .pk-section:first-of-type { break-before: auto; }
  .pk-keep { break-inside: avoid; }
  a { color: inherit !important; text-decoration: none !important; }
  .pk-doc { font-size: 11pt; }
}`;

function Section({ id, title, children, kicker }: { id: string; title: ReactNode; kicker?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="pk-section rounded-xl border border-[#E4DDD0] bg-white p-6 sm:p-8">
      {kicker && <p className="text-sm text-[#8A6A3A]">{kicker}</p>}
      <h2 className="font-br-serif text-2xl font-semibold text-[#0B1B2B]">{title}</h2>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

const Pill = ({ children, tone = 'gray' }: { children: ReactNode; tone?: 'gray' | 'green' | 'amber' | 'red' | 'ink' }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${{ gray: 'bg-[#F1EEE8] text-[#5C5A55]', green: 'bg-[#E7F0EA] text-[#2F5D45]', amber: 'bg-[#FBF0D9] text-[#8A5A00]', red: 'bg-[#F8E6E1] text-[#8E3A28]', ink: 'bg-[#0B1B2B] text-white' }[tone]}`}>{children}</span>
);

const H3 = ({ children }: { children: ReactNode }) => <h3 className="font-br-serif text-lg font-semibold text-[#0B1B2B]">{children}</h3>;
const tallyText = (t: any) => (t ? `${t.yes ?? 0}–${t.no ?? 0}${t.abstain ? `, ${t.abstain} abstaining` : ''}` : '');

export default async function Packet({ params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const { data: mt } = await db.from('br_meetings').select('*').eq('id', params.id).eq('org_id', O).maybeSingle();
  if (!mt) notFound();
  const execMeeting = mt.kind === 'executive';
  if (execMeeting && !s.can.restricted) notFound();

  const [{ data: agenda }, { data: motionRows }, { data: decisionRows }, { data: minutesRows }, { data: papers }, { data: roleRows }, rules, voters, { data: att }] = await Promise.all([
    db.from('br_agenda_items').select('*').eq('meeting_id', mt.id).order('ord'),
    db.from('br_motions').select('*').eq('org_id', O).or(`meeting_id.eq.${mt.id},status.in.(draft,open)`),
    db.from('br_decisions').select('*').eq('org_id', O).eq('review_status', 'approved').eq('restricted', false).order('decided_on', { ascending: false }),
    db.from('br_minutes').select('id, meeting_id, meeting_date, title, body, status, version, approved_at').eq('org_id', O).order('meeting_date', { ascending: false }),
    db.from('br_attachments').select('*').eq('org_id', O).eq('meeting_id', mt.id).eq('restricted', false).order('created_at'),
    db.from('br_roles').select('role, term_start, term_end, br_people(name)').eq('org_id', O).in('role', ['president', 'secretary', 'treasurer', 'gm']),
    orgRules(O), votingDirectors(O),
    db.from('br_attendance').select('person_id, present').eq('meeting_id', mt.id),
  ]);
  const finance = s.can.finance;
  const [{ data: brief }, { data: reserve }] = finance
    ? await Promise.all([
        db.from('br_briefs').select('id, insights, gm_note, approved_at, br_fin_periods(label)').eq('org_id', O).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle(),
        db.from('br_reserve_settings').select('*').eq('org_id', O).maybeSingle(),
      ])
    : [{ data: null }, { data: null }];

  const who = (role: string) => {
    const r = (roleRows ?? []).find((x: any) => x.role === role && activeRole(x));
    return r ? (r as any).br_people?.name ?? null : null;
  };
  const owners = { gm: who('gm') && `${who('gm')} (GM)`, treasurer: who('treasurer') && `${who('treasurer')} (treasurer)`, secretary: who('secretary') && `${who('secretary')} (secretary)` };

  const items = (agenda ?? []) as any[];
  const visibleItems = items.filter((a) => !a.restricted || s.can.restricted);
  const openItems = items.filter((a) => !a.restricted);
  const motions = ((motionRows ?? []) as any[]).filter((m) => !m.restricted);
  const decisions = (decisionRows ?? []) as any[];
  const matched = matchMotions(openItems, motions, mt.id);
  const meetingDay = new Date(mt.starts_at).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const delegated = rules.find((r) => r.key === 'delegated_spend');
  const qRule = rules.find((r) => r.key === 'board_quorum')?.params.quorum;
  const qNeed = qRule ? quorumRequired(qRule, voters.length) : Math.floor(voters.length / 2) + 1;
  const confirmed = (att ?? []).filter((a) => a.present && voters.some((v) => v.id === a.person_id)).length;

  // Minutes up for approval: those a consent item names, plus any unapproved minutes from before this meeting.
  const minutesItems = openItems.filter((a) => /minutes/i.test(a.title));
  const wantedDates = minutesItems.map((a) => dateInTitle(a.title)).filter(Boolean) as string[];
  const forApproval = ((minutesRows ?? []) as any[]).filter((m) => m.meeting_id !== mt.id && (wantedDates.includes(m.meeting_date) || (m.status !== 'approved' && m.meeting_date < meetingDay)));
  const missingMinutes = wantedDates.filter((d) => !forApproval.some((m) => m.meeting_date === d));
  const canReadDraftMinutes = s.can.vote || s.can.secretary || s.can.manage;
  const minutesById = new Map(((minutesRows ?? []) as any[]).map((m) => [m.id, m]));

  // Decision items: an agenda item with a motion behind it (or a decision item still waiting for one).
  const decisionItems = await Promise.all(openItems.filter((a) => matched.has(a.id) || a.kind === 'decision').map(async (a) => {
    const m = matched.get(a.id) ?? null;
    // Sample board: a visitor's own sample papers show only to that visitor.
    const myPapers = visibleToVisitor((papers ?? []) as any[], s.demoVisitor).filter((p) => p.agenda_item_id === a.id || (m && p.motion_id === m.id));
    if (!m) return { a, m, papers: myPapers, pf: null, related: [], readiness: null, money: null, priorStep: null, bidsWanted: null };
    const pf = ['draft', 'open'].includes(m.status) || !m.preflight ? await preflightFor(O, m) : m.preflight;
    const related = relatedDecisions(m, decisions);
    const prior = related.find((r) => r.why.startsWith('Earlier step'))?.d ?? null;
    const sc = finance && reserve && m.amount_cents ? fundingScenario({ reserve_cents: Number(reserve.reserve_cents), committed_cents: Number(reserve.committed_cents), quote_cents: Number(m.amount_cents), floor_cents: Number(reserve.floor_cents), units: Number(reserve.member_units), months: 12 }) : null;
    const bidsWanted = bidsRequired(related.map((r) => r.d.resolution));
    // The same readiness the motion page shows. readinessFor already counts papers on the motion and on
    // agenda items linked to it; papers on this (title-matched) item are added here.
    const extra = myPapers.filter((p) => p.motion_id !== m.id && a.motion_id !== m.id).map((p) => ({ title: p.title, kind: p.kind, href: p.url }));
    const readiness = await readinessFor(O, m, { preflight: pf, evidence: extra.length ? extra : undefined, sync: true });
    // Paid on its scheduled date (month-by-month forecast), alongside the "paid today" figures above.
    const money = sc ? { ...sc, onSchedule: await reserveScheduleFor(O, m) } : null;
    return { a, m, papers: myPapers, pf, related, readiness, money, priorStep: prior, bidsWanted };
  }));
  const decisionIds = new Set(decisionItems.map((x) => x.a.id));
  const canAttach = (s.can.manage || s.can.gm || s.can.treasurer) && !(s.org.is_demo && s.actingAs);
  const when = fmtDateTime(mt.starts_at);
  const num = new Map(visibleItems.map((a, i) => [a.id, i + 1]));

  return (
    <div className="pk-doc space-y-6">
      <style>{PRINT_CSS}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/boardroom/app/meetings#m-${mt.id}`} className="text-sm font-semibold text-[#7A5C2E] hover:underline">Back to meetings</Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-[#7A766C] sm:inline">Choose “Save as PDF” in the print window.</span>
          <PrintButton />
        </div>
      </div>

      {/* Cover */}
      <section id="cover" className="pk-section overflow-hidden rounded-2xl bg-[#0B1B2B] px-7 py-9 text-white sm:px-10 print:bg-white print:text-[#0B1B2B]">
        <p className="font-br-serif text-lg text-[#D8BE8C] print:text-[#8A6A3A]">{s.org.name}</p>
        <h1 className="mt-2 font-br-serif text-4xl font-semibold leading-tight">Board packet</h1>
        <p className="mt-1 font-br-serif text-2xl">{mt.title}</p>
        <dl className="mt-6 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="text-white/60 print:text-[#7A766C]">When</dt><dd className="font-semibold">{when} (Pacific time)</dd></div>
          {mt.location && <div><dt className="text-white/60 print:text-[#7A766C]">Where</dt><dd className="font-semibold">{mt.location}</dd></div>}
          <div><dt className="text-white/60 print:text-[#7A766C]">Quorum</dt><dd className="font-semibold">{qNeed} of {voters.length} directors{confirmed ? `, ${confirmed} confirmed so far` : ''}</dd></div>
          <div><dt className="text-white/60 print:text-[#7A766C]">Prepared</dt><dd className="font-semibold">{fmtDateTime(new Date().toISOString())} for {s.person.name}</dd></div>
        </dl>
        {s.org.is_demo && <p className="mt-6 text-xs text-white/60 print:text-[#7A766C]">Sample board. Fictional club, people and records.</p>}
        <p className="mt-6 text-xs text-white/60 print:text-[#7A766C]">Confidential board material. Please don’t forward it outside the board.</p>
      </section>

      {/* Agenda */}
      <Section id="agenda" title="Agenda">
        {execMeeting && <p className="text-sm text-[#5C5A55]">This is an executive session. Its papers are handled in the session, not in the packet.</p>}
        <ol className="divide-y divide-[#EFE9DE]">
          {visibleItems.map((a) => (
            <li key={a.id} className="flex gap-4 py-3">
              <span className="w-6 shrink-0 font-br-serif text-lg text-[#B08D57]">{num.get(a.id)}</span>
              <div className="min-w-0 flex-1">
                {a.restricted ? (
                  <>
                    <p className="font-semibold">Executive session: {a.title}</p>
                    <p className="text-sm text-[#7A766C]">Taken up in executive session. Nothing about it is in this packet.</p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">{decisionIds.has(a.id) && !execMeeting ? <a href={`#item-${a.id}`} className="hover:underline">{a.title}</a> : a.title}</p>
                    <p className="text-sm text-[#7A766C]">{AGENDA_KIND[a.kind] ?? a.kind}{a.presenter ? `, presented by ${a.presenter}` : ''}</p>
                    {a.body && <p className="mt-1 text-sm text-[#5C5A55]">{a.body}</p>}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
        {visibleItems.length === 0 && <p className="text-sm text-[#7A766C]">No agenda items yet.</p>}
      </Section>

      {!execMeeting && (minutesItems.length > 0 || forApproval.length > 0) && (
        <Section id="minutes" title="Minutes up for approval">
          {!canReadDraftMinutes ? <p className="text-sm text-[#5C5A55]">Draft minutes go to directors and the secretary.</p> : (
            <>
              {forApproval.map((m) => (
                <article key={m.id} className="pk-keep">
                  <div className="flex flex-wrap items-center gap-2"><H3>{m.title}</H3><Pill tone={m.status === 'approved' ? 'green' : 'amber'}>{m.status === 'approved' ? 'Already approved' : `Draft, version ${m.version}`}</Pill></div>
                  <div className="mt-2 whitespace-pre-wrap rounded-lg bg-[#FBF9F5] p-4 font-br-serif text-[15px] leading-relaxed">{m.body}</div>
                </article>
              ))}
              {missingMinutes.map((d) => <p key={d} className="rounded-lg border border-dashed border-[#DCD4C5] px-4 py-3 text-sm text-[#7A766C]">The minutes of {fmtDate(d, 'long')} aren’t in Boardroom yet. {owners.secretary ? `${owners.secretary} can` : 'The secretary can'} add them under Meetings.</p>)}
            </>
          )}
        </Section>
      )}

      {!execMeeting && finance && (
        <Section id="brief" title="Treasurer’s Brief" kicker={(brief as any)?.br_fin_periods?.label}>
          {!brief ? <p className="text-sm text-[#7A766C]">No approved Treasurer’s Brief yet. Once the treasurer approves one, its summary appears here.</p> : (
            <>
              <ul className="space-y-3">
                {(((brief as any).insights as any[]) ?? []).slice(0, 6).map((i) => (
                  <li key={i.id} className="pk-keep flex gap-3">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.severity === 'act' ? 'bg-[#A24936]' : i.severity === 'watch' ? 'bg-[#C9962E]' : 'bg-[#5B7B6A]'}`} aria-hidden />
                    <div><p className="font-semibold">{i.finding}</p><p className="text-sm text-[#5C5A55]">{i.action}</p></div>
                  </li>
                ))}
              </ul>
              {(brief as any).gm_note && <p className="text-sm text-[#5C5A55]"><b>GM’s note:</b> {(brief as any).gm_note}</p>}
              <p className="text-xs text-[#7A766C]">Approved {fmtDate((brief as any).approved_at, 'long')}. <Link href="/boardroom/app/financials" className="underline print:hidden">Full brief</Link></p>
            </>
          )}
        </Section>
      )}

      {!execMeeting && decisionItems.map(({ a, m, papers: ps, pf, related, readiness, money, priorStep, bidsWanted }) => {
        const outstanding = readiness?.items.filter((x) => x.state === 'missing' || x.state === 'not_confirmed') ?? [];
        const next = outstanding.find((x) => x.owner);
        const checks = readiness?.items.filter((x) => x.state !== 'info') ?? [];
        return (
          <Section key={a.id} id={`item-${a.id}`} kicker={`Item ${num.get(a.id)}, ${(AGENDA_KIND[a.kind] ?? a.kind).toLowerCase()}`} title={a.title}>
            {!m ? (
              <p className="rounded-lg border border-dashed border-[#DCD4C5] px-4 py-3 text-sm text-[#7A766C]">No motion has been written for this item yet. Until there is one, the board can discuss it but has nothing exact to vote on.</p>
            ) : (
              <>
                <div className="pk-keep">
                  <div className="flex flex-wrap items-center gap-2"><H3>The proposed motion</H3>{m.status === 'draft' && <Pill tone="amber">Draft</Pill>}{m.version > 1 && <Pill>Version {m.version}</Pill>}</div>
                  <blockquote className="mt-2 border-l-4 border-[#B08D57] bg-[#FBF9F5] px-4 py-3 font-br-serif text-lg leading-relaxed">{m.body}</blockquote>
                  <p className="mt-1 text-sm text-[#7A766C]">{m.amount_cents != null ? `${usd(m.amount_cents)}. ` : ''}<Link href={`/boardroom/app/motions/${m.id}`} className="underline print:hidden">Open the motion</Link></p>
                </div>

                {priorStep && (
                  <p className="pk-keep rounded-lg bg-[#FBF0D9] px-4 py-3 text-sm text-[#5F4300]"><b>No contract has been approved.</b> On {fmtDate(priorStep.decided_on, 'long')} the board voted{priorStep.tally ? ` ${tallyText(priorStep.tally)}` : ''} on an earlier step only: “{priorStep.resolution}” That vote did not approve a contract or the spending.</p>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="pk-keep rounded-lg border border-[#EFE9DE] p-4">
                    <H3>Who decides</H3>
                    {(() => { const d = decisionOf(pf); const members = d.boardRole === 'recommends' || d.decider === 'members_maybe'; return (
                      <>
                        <p className={`mt-1 font-semibold ${members ? 'text-[#8E3A28]' : ''}`}>{pf.decision || members ? d.headline : ROUTE[pf.route] ?? pf.route}</p>
                        {d.reason && <p className="mt-1 text-sm text-[#5C5A55]">{d.reason}</p>}
                      </>
                    ); })()}
                    {(pf.votes ?? []).length > 0 ? <div className="mt-2 space-y-3">{(pf.votes as VoteStep[]).map((v, i) => <VoteBlock key={i} v={v} />)}</div> : (
                      <>
                        {pf.quorum && <p className="text-sm text-[#5C5A55]">Quorum: {pf.quorum}.</p>}
                        {pf.threshold && <p className="text-sm text-[#5C5A55]">Vote needed: {pf.threshold}.</p>}
                      </>
                    )}
                    {delegated?.params.limit_cents != null && m.category === 'spend' && m.amount_cents != null && m.amount_cents > delegated.params.limit_cents && <p className="text-sm text-[#5C5A55]">Above the GM’s {usd(delegated.params.limit_cents)} spending authority, so the board decides.</p>}
                    {pf.steps?.length > 0 && !(pf.votes ?? []).some((v: VoteStep) => v.body === 'members') && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#5C5A55]">{pf.steps.map((x: string) => <li key={x}>{x}</li>)}</ul>}
                  </div>
                  <div className="pk-keep rounded-lg border border-[#EFE9DE] p-4">
                    <div className="flex flex-wrap items-center gap-2"><H3>Ready to decide?</H3>{readiness && (outstanding.length ? <Pill tone="red">{outstanding.length} missing</Pill> : <Pill tone="green">Ready</Pill>)}</div>
                    <ul className="mt-2 space-y-2 text-sm">{checks.map((x) => <ReadyRow key={x.key} x={x} />)}</ul>
                    {next && <p className="mt-3 text-sm"><b>Next step:</b> {next.ownerName ?? next.owner} to {next.todo ?? `bring the ${next.label.charAt(0).toLowerCase() + next.label.slice(1)}`}{next.due ? ` by ${fmtDate(next.due)}` : ''}.</p>}
                  </div>
                </div>

                {finance && m.amount_cents != null && (
                  <div className="pk-keep">
                    <H3>Financial impact</H3>
                    {!money ? <p className="mt-1 text-sm text-[#7A766C]">Reserve figures aren’t set up, so the effect on reserves can’t be shown.</p> : (
                      <>
                        <dl className="mt-2 grid gap-3 text-sm sm:grid-cols-4">
                          <Fig label="Reserve available now" value={usd(money.cashAfterCommitments)} note={`${usd(Number(reserve!.reserve_cents))} less ${usd(Number(reserve!.committed_cents))} committed`} />
                          <Fig label="This motion" value={usd(m.amount_cents)} />
                          <Fig label="Left if paid today" value={usd(money.cashAfterProject)} />
                          <Fig label="The board’s floor" value={usd(Number(reserve!.floor_cents))} tone={money.gap > 0 ? 'red' : 'green'} note={money.gap > 0 ? `${usd(money.gap)} below it` : 'Stays above it'} />
                        </dl>
                        {money.onSchedule && (() => { const v = money.onSchedule.low - Number(reserve!.floor_cents); return <p className="mt-2 text-sm text-[#5C5A55]">On the {money.onSchedule.label} schedule{money.onSchedule.known ? '' : ' (month assumed)'}, cash is lowest right after the payment: <b>{usd(money.onSchedule.low)}</b>, {usd(Math.abs(v))} {v >= 0 ? 'above' : 'below'} the floor (contributions keep arriving until the payment). The figures above are if it were paid today. The month-by-month forecast is on Capital &amp; Reserves.</p>; })()}
                        {!/reserve/i.test(m.body) && <p className="mt-2 text-xs text-[#7A766C]">The motion doesn’t say where the money comes from. These figures assume the capital reserve.</p>}
                        {money.gap > 0 && money.oneTimePerUnit != null && <p className="mt-2 text-sm text-[#5C5A55]">Closing the gap would take about {usd(money.oneTimePerUnit)} per membership ({Number(reserve!.member_units)} memberships). That is a hypothetical, not a plan: an assessment needs the members’ approval.</p>}
                      </>
                    )}
                  </div>
                )}

                <div>
                  <H3>Earlier decisions that bear on this</H3>
                  {related.length === 0 ? <p className="mt-1 text-sm text-[#7A766C]">None found in the decision log.</p> : (
                    <ul className="mt-2 space-y-3">
                      {related.map(({ d, why }) => {
                        const src = sourceSentence(d.minutes_id ? minutesById.get(d.minutes_id)?.body : null, d.resolution) || d.source_excerpt;
                        const mins = d.minutes_id ? minutesById.get(d.minutes_id) : null;
                        return (
                          <li key={d.id} className="pk-keep rounded-lg border border-[#EFE9DE] p-4">
                            <p className="text-xs text-[#8A6A3A]">{why}</p>
                            <p className="font-semibold"><Link href={`/boardroom/app/decisions#${d.id}`} className="hover:underline">{d.title}</Link></p>
                            <p className="text-sm text-[#7A766C]">{fmtDate(d.decided_on, 'long')}, {d.status}{d.tally ? `, ${tallyText(d.tally)}` : ''}</p>
                            <p className="mt-1 text-sm">{d.resolution}</p>
                            {src && <p className="mt-2 text-sm text-[#5C5A55]">From {mins ? `the ${mins.title.replace(/^Regular Board Meeting, /, '')} minutes` : 'the minutes'}: <span className="font-br-serif italic">“{src}”</span></p>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div>
                  <H3>Rules that apply</H3>
                  {(pf.authorities ?? []).length === 0 ? <p className="mt-1 text-sm text-[#7A766C]">No rules on file for this kind of decision.</p> : (
                    <ul className="mt-2 space-y-3">
                      {pf.authorities.map((r: any) => (
                        <li key={r.key} className="pk-keep">
                          <p className="text-sm font-semibold">{r.label}{r.ref ? <span className="font-normal text-[#7A766C]">, {r.ref}</span> : null}{!r.verified && <span className="ml-2"><Pill tone="amber">Not verified yet</Pill></span>}</p>
                          {r.quote && <blockquote className="mt-1 border-l-2 border-[#D8BE8C] pl-3 font-br-serif text-[15px] italic leading-snug text-[#3A3833]">“{r.quote}”</blockquote>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}

            <div>
              <H3>Supporting papers</H3>
              <ul className="mt-2 space-y-2 text-sm">
                {ps.map((p: any) => (
                  <li key={p.id} className="pk-keep flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-[#EFE9DE] px-4 py-3">
                    <div className="min-w-0">
                      <p>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{paperTitle(p.title)}</a> : <b>{paperTitle(p.title)}</b>}{p.amount_cents != null ? `, ${usd(p.amount_cents)}` : ''}<span className="ml-2 text-xs text-[#7A766C]">{ATTACHMENT_KIND[p.kind] ?? 'Paper'}</span>{p.demo_visitor && <span className="ml-2 text-xs font-semibold text-[#2F5D45] print:hidden">Sample you attached (only you see it)</span>}</p>
                      {p.body && <p className="mt-1 text-[#5C5A55]">{p.body}</p>}
                      {p.url && <p className="hidden break-all text-xs text-[#7A766C] print:block">{p.url}</p>}
                    </div>
                    {canAttach && <RemovePaper id={p.id} />}
                  </li>
                ))}
                {m && expectedPapers(readiness?.items ?? [], ps, bidsWanted ?? 1).map((x) => <li key={x} className="rounded-lg border border-dashed border-[#DCD4C5] px-4 py-3 text-[#7A766C]">{x}: not attached yet.</li>)}
                {ps.length === 0 && (!m || expectedPapers(readiness?.items ?? [], ps, bidsWanted ?? 1).length === 0) && <li className="text-[#7A766C]">No papers attached.</li>}
              </ul>
              {canAttach && <AttachPaper meetingId={mt.id} agendaItemId={a.id} motionId={m?.id ?? null} />}
            </div>
          </Section>
        );
      })}

      {!execMeeting && (
        <p className="text-xs text-[#7A766C]">Assembled by Boardroom from the club’s own records on {fmtDate(new Date().toISOString(), 'long')}. Quotations are verbatim from the minutes and governing documents on file. Readiness reflects only what’s attached here; anything not attached is treated as not yet confirmed.</p>
      )}
    </div>
  );
}

/** Done: green check. Missing: red, with the owner and due date from the linked assignment. */
function ReadyRow({ x }: { x: ReadinessItem }) {
  const done = x.state === 'met';
  return (
    <li className="flex gap-2">
      <span aria-hidden className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${done ? 'bg-[#2F5D45]' : 'bg-[#A24936]'}`}>{done ? '✓' : '!'}</span>
      <span>
        <span className={`font-semibold ${done ? 'text-[#2F5D45]' : 'text-[#8E3A28]'}`}>{readinessLine(x)}</span>
        {x.detail && <span className="block text-[#7A766C]">{x.detail}</span>}
      </span>
    </li>
  );
}

/** One vote, in full: who votes, quorum, what it's counted against, abstentions, votes needed. */
function VoteBlock({ v }: { v: VoteStep }) {
  return (
    <div className="text-sm text-[#5C5A55]">
      <p className="font-semibold text-[#0B1B2B]">{v.body === 'board' ? 'Board vote' : 'Member vote'}: {v.rule}{v.ref ? <span className="font-normal text-[#7A766C]"> ({shortRef(v.ref)})</span> : null}</p>
      <p>{v.purpose}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        <li>Who votes: {v.explain.eligible}</li>
        <li>Quorum: {v.explain.quorum}</li>
        <li>{v.explain.counts}</li>
        <li>{v.explain.abstentions}</li>
        <li>{v.explain.needed}</li>
      </ul>
    </div>
  );
}

function Fig({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'red' | 'green' }) {
  return (
    <div className="rounded-lg bg-[#FBF9F5] p-3">
      <dt className="text-[#7A766C]">{label}</dt>
      <dd className={`font-br-serif text-xl font-semibold ${tone === 'red' ? 'text-[#8E3A28]' : ''}`}>{value}</dd>
      {note && <dd className={`text-xs ${tone === 'red' ? 'text-[#8E3A28]' : 'text-[#7A766C]'}`}>{note}</dd>}
    </div>
  );
}

/** Papers the readiness list expects but the packet doesn't have, named plainly. */
function expectedPapers(items: ReadinessItem[], ps: any[], want: number): string[] {
  const out: string[] = [];
  for (const x of items) {
    if (x.state !== 'missing' && x.state !== 'not_confirmed') continue;
    if (x.key === 'bid_comparison') {
      const have = ps.filter((p) => p.kind === 'bid').length;
      for (let i = have; i < want; i++) out.push(`Vendor bid ${i + 1}`);
    } else if (x.key === 'gm_recommendation') out.push('GM’s written recommendation');
    else if (x.key === 'funding_plan') out.push('Treasurer’s funding plan');
  }
  return out;
}
