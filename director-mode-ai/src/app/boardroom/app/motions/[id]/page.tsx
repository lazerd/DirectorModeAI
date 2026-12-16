import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { evaluateMotion, readinessFor } from '@/lib/boardroom/motions';
import { authoritySummary, CATEGORIES, decisionOf } from '@/lib/boardroom/preflight';
import { cleanFactValues } from '@/lib/boardroom/facts';
import { motionSubject } from '@/lib/boardroom/elements';
import { canSeeNamedChoices, isMeetingMotion, legalReviewMissing, showsResult, stageNotice, voteStage, voteVisibility } from '@/lib/boardroom/voting';
import KeepOutOfAi from '@/components/boardroom/KeepOutOfAi';
import { Badge, Card, Disclosure, FactTable, PageHead, STATUS_TONE, SummaryStrip, consentCount, fmtDate, fmtDateTime, forDecision, label, linkCls, sentence, usd } from '@/components/boardroom/kit';
import { quorumRequired, requiredYes, thresholdLabel, yesVotesText } from '@/lib/boardroom/rules';
import PreflightPanel, { PF_STATUS_LABEL, ReadinessPanel } from '@/components/boardroom/PreflightPanel';
import MotionControls from '@/components/boardroom/MotionControls';
import RoomVote from '@/components/boardroom/RoomVote';
import { LegalReviewForm } from '@/components/boardroom/VotingClient';
import { AttachForAssignment } from '@/components/boardroom/AttachMissing';
import { assignmentsForVisitor } from '@/lib/boardroom/demo/visitor';
import { DEMO_PAPERS, kindForAssignment } from '@/lib/boardroom/demo/visible';

export const dynamic = 'force-dynamic';
const CAT = Object.fromEntries(CATEGORIES);
const OUTCOME_LABEL: Record<string, string> = { carried: 'Carried', failed: 'Failed', pending: 'Pending', no_quorum: 'No quorum', review_required: 'Needs review', disputed: 'No quorum (disputed)', withdrawn: 'Withdrawn' };
const choiceTone = (c: string) => (c === 'yes' ? 'green' : c === 'no' ? 'red' : 'gray');

export default async function MotionPage({ params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', params.id).eq('org_id', s.org.id).maybeSingle();
  if (!m || (m.restricted && !s.can.restricted)) notFound();
  const [{ data: versions }, { data: meeting }, { data: recusals }, { data: nudges }] = await Promise.all([
    db.from('br_motion_versions').select('version, title, body, amount_cents, created_at').eq('motion_id', m.id).order('version', { ascending: false }),
    m.meeting_id ? db.from('br_meetings').select('id, title, starts_at, status').eq('id', m.meeting_id).maybeSingle() : Promise.resolve({ data: null }),
    db.from('br_recusals').select('person_id, reason').eq('motion_id', m.id),
    db.from('br_nudges').select('created_at, sent').eq('motion_id', m.id).order('created_at', { ascending: false }).limit(1),
  ]);
  const ev = await evaluateMotion(m, m.status !== 'open');
  const pf = ev.pf;
  const live = ['draft', 'open'].includes(m.status);
  // The same readiness the board packet shows; open items with an owner become linked assignments.
  const readiness = live ? await readinessFor(s.org.id, m, { preflight: pf, sync: true }) : null;
  const { data: taskRows } = await db.from('br_action_items').select('id, title, status, due_date, source_key, motion_id, owner_id, notes, br_people(name)').eq('motion_id', m.id).like('source_key', 'readiness:%');
  // Sample board: a visitor's own sample paper closes the matching assignment, for that visitor only.
  const tasks = await assignmentsForVisitor(s.org.id, s.org.is_demo, s.demoVisitor, (taskRows ?? []) as any[]);
  const stage = voteStage(m, meeting);
  const notice = stageNotice(stage, meeting ? fmtDateTime(meeting.starts_at) : null, m.method);
  // Attendance comes only from a real meeting that has started (or, once decided, from the recorded result).
  const presentShown = live ? ev.present : (m.result?.present ?? null);
  const presentAtStartShown = live ? ev.presentAtStart : (m.result?.presentAtStart ?? null);
  const authority = authoritySummary(pf, ev.voters.length);
  const vis = voteVisibility(s.org.settings);
  const viewer = { roles: s.roles.map((r) => r.role), voting: s.can.vote, owner: s.can.owner };
  const seeAdvanceNames = canSeeNamedChoices('advance', vis, viewer);
  const seeFinalNames = canSeeNamedChoices('final', vis, viewer);

  const meetingMotion = isMeetingMotion(m);
  const consent = m.method === 'written_consent';
  const secret = m.method === 'secret_ballot';
  const isVoter = ev.voters.some((v) => v.id === s.person.id);
  const myChoice = secret ? (ev.voted.has(s.person.id) ? 'cast' : null) : (meetingMotion ? ev.advance.choices.get(s.person.id) : ev.choices.get(s.person.id)) ?? null;
  const recused = new Set((recusals ?? []).map((r) => r.person_id));
  const { data: att } = meeting ? await db.from('br_attendance').select('person_id, present, left_at').eq('meeting_id', meeting.id) : { data: [] as any[] };
  const attState = new Map<string, 'present' | 'absent' | 'left'>(((att ?? []) as any[]).map((a) => [a.person_id, !a.present ? 'absent' : a.left_at ? 'left' : 'present']));
  const outcome = m.status === 'open' || m.status === 'draft' ? ev.result.outcome : m.status;
  const lrMissing = legalReviewMissing(pf, m.params);
  const advanceCount = ev.advance.voted.size;
  const at = ev.advance.tally;

  // Presentation only: the status a director understands at a glance, and the decision summary strip.
  const headStatus = m.status !== 'open' ? m.status : consent ? 'awaiting_consent' : meetingMotion ? (ev.phase === 'in_meeting' ? 'in_meeting' : 'awaiting_meeting') : 'open';
  const missing = readiness ? readiness.items.filter((i) => i.state === 'missing' || i.state === 'not_confirmed') : [];
  const inOffice = ev.voters.length;
  const tr = pf.route !== 'delegated' ? pf.thresholdRule : null;
  const qNeed = pf.quorumRule ? quorumRequired(pf.quorumRule, inOffice) : null;
  const zero = { yes: 0, no: 0, abstain: 0, recuse: 0 };
  const perPresent = !!tr && (tr.kind === 'majority_present' || tr.kind === 'fraction_present');
  const yesAll = !tr ? null : perPresent ? requiredYes(tr, inOffice, inOffice, zero) : tr.kind === 'majority_cast' || tr.kind === 'unanimous_in_office' ? null : requiredYes(tr, inOffice, null, zero);
  const yesBare = perPresent && qNeed && qNeed !== inOffice ? requiredYes(tr!, inOffice, qNeed, zero) : null;
  const unsettled = authority.boardRole === 'recommends' || authority.boardRole === 'unsettled';
  const decisionDate = live ? (meeting ? meeting.starts_at : consent ? m.closes_at : null) : (m.decided_at ?? meeting?.starts_at ?? null);
  // Round 8: only "Authority confirmed" (every material fact confirmed, nothing disputed) counts as settled.
  const authorityNeedsLook = pf.authority ? pf.authority.state !== 'confirmed' : pf.status !== 'eligible';

  return (
    <div className="space-y-6">
      <Link href="/boardroom/app/motions" className={`inline-flex min-h-[44px] items-center text-sm ${linkCls}`}>Motions &amp; votes</Link>
      <div>
        <PageHead eyebrow={`${CAT[m.category] ?? m.category}, ${label(m.method)}`} title={m.title}>
          <Badge status={headStatus} />
          {m.restricted && <Badge status="executive" />}
          {!m.restricted && <KeepOutOfAi kind="motion" id={m.id} excluded={!!m.ai_excluded} canEdit={(s.can.manage || s.can.gm) && !s.org.is_demo} />}
        </PageHead>
        {/* Decision summary: the whole situation in one line. */}
        <SummaryStrip className="-mt-2 sm:-mt-4" items={[
          { label: 'Amount', value: m.amount_cents != null ? usd(m.amount_cents) : 'None' },
          { label: live ? 'Decision date' : 'Decided', value: decisionDate ? fmtDate(decisionDate) : 'Not set', note: live && meeting ? meeting.title : live && consent ? 'Consents due' : undefined },
          { label: 'Who decides', value: <span className={unsettled ? 'text-[#8E3A28]' : ''}>{DECIDER_SHORT[decisionOf(pf).decider] ?? authority.decider}</span> },
          { label: 'Readiness', value: !readiness ? (live ? '—' : 'Decided') : missing.length
            ? <span className="inline-flex items-center gap-2 text-[#8E3A28]"><span aria-hidden className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#A24936] text-[13px] font-bold text-white">!</span>{missing.length} {missing.length === 1 ? 'item' : 'items'} missing</span>
            : <span className="inline-flex items-center gap-2 text-[#2F5D45]"><span aria-hidden className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#2F5D45] text-[13px] font-bold text-white">✓</span>Ready</span>,
            href: readiness ? '#ready' : undefined },
        ]} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card title={<>Motion {m.version > 1 && <span className="text-sm font-normal text-[#6B675F]">version {m.version}</span>}</>}>
            <p className="font-br-serif text-lg leading-relaxed">{m.body}</p>
            <dl className="mt-4 grid gap-3 text-[15px] sm:grid-cols-2">
              {meeting && (live ? <div><dt className="text-sm text-[#6B675F]">{forDecision(meeting.starts_at)}</dt><dd className="font-semibold">{meeting.title}, {fmtDateTime(meeting.starts_at)}</dd></div>
                : <div><dt className="text-sm text-[#6B675F]">Decided at</dt><dd className="font-semibold">{meeting.title}, {fmtDateTime(meeting.starts_at)}</dd></div>)}
              {consent && m.closes_at && <div><dt className="text-sm text-[#6B675F]">Consents due</dt><dd className="font-semibold">{fmtDateTime(m.closes_at)}</dd></div>}
              {m.params?.rationale && <div className="sm:col-span-2"><dt className="text-sm text-[#6B675F]">Why</dt><dd>{m.params.rationale}</dd></div>}
            </dl>
            {(versions?.length ?? 0) > 1 && (
              <details className="mt-4 text-sm"><summary className="flex min-h-[44px] cursor-pointer items-center font-semibold text-[#7A5C2E]">Earlier versions</summary>
                {versions!.slice(1).map((v) => <div key={v.version} className="mt-2 rounded-md bg-[#FBF9F5] p-3"><p className="text-[13px] text-[#6B675F]">Version {v.version}, {fmtDateTime(v.created_at)}</p><p>{v.body}</p></div>)}
                <p className="mt-2 text-[13px] text-[#6B675F]">{consent ? 'Consents to earlier versions are kept as history only. Every director consents again to the current text.' : 'Advance indications on earlier versions are kept as history only. The vote is taken on the final text.'}</p>
              </details>
            )}
          </Card>

          {pf.legalReview && live && (
            <Card title={pf.legalReview.kind === 'discipline' ? 'Legal review of the discipline procedure' : pf.legalReview.kind === 'member_approval' ? 'Review: member and class approvals' : 'Review: which amendment provision governs'}>
              <LegalReviewForm motionId={m.id} need={pf.legalReview} competing={pf.competing ?? null} existing={m.params?.legal_review ?? null} canRecord={s.can.secretary} />
            </Card>
          )}

          {s.can.manage && live && meetingMotion && !consent && ev.phase === 'in_meeting' && (
            <Card title="At the meeting">
              {lrMissing ? <p className="text-sm text-[#8A5A00]">{lrMissing}</p> : (
                <>
                  <p className="mb-3 text-[15px] text-[#55534E]">The meeting has started. Record the vote as it was taken in the room: mark every director, and confirm each vote on the final text (version {m.version}). Advance indications prefill the form but don’t count until confirmed.</p>
                  <RoomVote voters={ev.voters.map((v) => ({ id: v.id, name: v.name }))} meetings={[]} categories={CATEGORIES as any}
                    motion={{ id: m.id, title: m.title, method: m.method, version: m.version, body: m.body }}
                    prefill={seeAdvanceNames ? Object.fromEntries(ev.advance.choices) : {}}
                    attendance={Object.fromEntries(attState)} />
                </>
              )}
            </Card>
          )}

          <MotionControls
            motion={{ id: m.id, status: m.status, version: m.version, method: m.method, title: m.title, body: m.body, amount: m.amount_cents ? String(m.amount_cents / 100) : '', meetingMotion, phase: ev.phase }}
            canVote={isVoter && m.status === 'open'} myChoice={myChoice} canManage={s.can.manage} canEdit={s.can.manage || m.created_by === s.person.id}
            outstanding={ev.voters.length - (meetingMotion && !secret ? advanceCount : ev.voted.size)} lastNudge={nudges?.[0]?.created_at ?? null}
          />

          {/* Before / during the meeting: advance indications are shown apart from votes, and never as a result. */}
          {live && meetingMotion && !secret && stage !== 'draft' && (
            <Card title="Advance indications" action={<Badge tone="gray">Not votes</Badge>}>
              <p className="text-[15px] text-[#55534E]">{advanceCount} of {ev.voters.length} directors have given a non-binding advance indication on version {m.version}. Nothing is decided until the vote is taken at the meeting{ev.phase === 'before_meeting' && meeting ? `, ${fmtDateTime(meeting.starts_at)}` : ''}.</p>
              <div className="mt-4 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
                {([['yes', 'Leaning yes'], ['no', 'Leaning no'], ['abstain', 'Abstain'], ['recuse', 'Recused']] as const).map(([k, l]) => (
                  <div key={k} className="rounded-lg bg-[#FBF9F5] p-3"><p className="font-br-serif text-[28px] font-semibold leading-none tabular-nums">{at[k]}</p><p className="mt-1 text-[13px] text-[#6B675F]">{l}</p></div>
                ))}
              </div>
              {seeAdvanceNames ? (
                <ul className="mt-4 divide-y divide-[#EFE9DE] text-sm">
                  {ev.voters.map((v) => { const c = ev.advance.choices.get(v.id); return (
                    <li key={v.id} className="flex min-h-[44px] items-center justify-between py-2 text-[15px]"><span>{v.name}</span>{c ? <Badge tone={choiceTone(c)}>{c}</Badge> : <span className="text-[13px] text-[#6B675F]">No indication</span>}</li>
                  ); })}
                </ul>
              ) : <p className="mt-3 text-[13px] text-[#6B675F]">{myChoice ? `Yours: ${myChoice}. ` : ''}Individual indications are visible only to {vis.advance === 'self' ? 'each director for their own' : vis.advance === 'directors' ? 'voting directors' : 'the director, the president and the secretary'} (a club setting).</p>}
            </Card>
          )}

          <Card title={consent ? 'Written consents' : showsResult(stage) ? 'Votes' : 'Result'}>
            {!showsResult(stage) && notice ? (
              <div className="text-sm" role="status">
                <p className="font-semibold"><Badge tone="gray">{notice.title}</Badge></p>
                <p className="mt-2 text-[15px] text-[#55534E]">{notice.body}</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
                  {(consent ? [['yes', 'Consented'], ['no', 'Declined'], ['recuse', 'Conflict'], ['abstain', 'Abstained']] as const : [['yes', 'Yes'], ['no', 'No'], ['abstain', 'Abstain'], ['recuse', 'Recused']] as const).map(([k, l]) => (
                    <div key={k} className="rounded-lg bg-[#FBF9F5] p-3"><p className="font-br-serif text-[28px] font-semibold leading-none tabular-nums">{ev.tally[k]}</p><p className="mt-1 text-[13px] text-[#6B675F]">{l}</p></div>
                  ))}
                </div>
                <div className="mt-4 rounded-lg border border-[#EFE9DE] p-3 text-[15px] sm:p-4">
                  {consent ? <p>{consentCount(ev.tally.yes, ev.voters.length)}. It takes all {ev.voters.length}{s.org.state === 'CA' ? ' (Corp. Code §7211(b))' : ''}.</p>
                    : <p><b>{ev.result.requiredYes}</b>{yesVotesText(ev.threshold, ev.result.requiredYes).replace(/^\d+/, '')} needed{pf.threshold ? `: ${pf.threshold}` : ''}.</p>}
                  {presentShown != null && !consent && <p className="mt-1 text-[#55534E]">{presentShown} of {live ? ev.voters.length : m.result?.inOffice ?? ev.voters.length} directors present for the vote{presentAtStartShown != null && presentAtStartShown > presentShown ? ` (${presentAtStartShown - presentShown} left during the meeting)` : ''}{ev.result.quorum.required ? `; quorum is ${ev.result.quorum.required}` : ''}.</p>}
                  <p className="mt-2 flex flex-wrap items-center gap-2">{live ? 'Result so far' : 'Result'}: <Badge tone={STATUS_TONE[outcome] ?? 'amber'}>{OUTCOME_LABEL[outcome] ?? label(outcome)}</Badge></p>
                  {ev.result.notes.map((n, i) => <p key={i} className="mt-2 text-[13px] text-[#7A4F00]">{n}</p>)}
                </div>
                {secret ? (
                  <p className="mt-3 text-[13px] text-[#6B675F]">{m.result?.paper ? `Paper secret ballot. Counted by ${m.result.paper.counted_by}; ${m.result.paper.total_ballots} ballots; totals attested by ${m.result.paper.attested_by}, ${fmtDateTime(m.result.paper.attested_at)}.` : 'Digital secret ballot: ClubMode records who has voted separately from the choices, with no link between them, so no one (including administrators) can see how anyone voted.'}</p>
                ) : (consent ? (live ? seeAdvanceNames : seeFinalNames) : seeFinalNames) ? (
                  <ul className="mt-4 divide-y divide-[#EFE9DE] text-sm">
                    {ev.voters.map((v) => {
                      const c = ev.choices.get(v.id);
                      const a = attState.get(v.id);
                      return (
                        <li key={v.id} className="flex min-h-[44px] items-center justify-between py-2 text-[15px]">
                          <span>{v.name}{recused.has(v.id) && <span className="ml-2 text-[13px] text-[#7A4F00]">Recused</span>}</span>
                          {c ? <Badge tone={choiceTone(c)}>{consent ? (c === 'yes' ? 'Consented' : c === 'no' ? 'Declined' : c === 'recuse' ? 'Conflict' : c) : c}</Badge> : <span className="text-[13px] text-[#6B675F]">{a === 'absent' ? 'Absent' : a === 'left' ? 'Left before the vote' : consent ? 'Not yet' : 'Not recorded'}</span>}
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="mt-3 text-[13px] text-[#6B675F]">Totals only. How each director voted is visible to {vis.final === 'directors' ? 'voting directors, the president and the secretary' : 'the director, the president and the secretary'} (a club setting).</p>}
              </>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          {readiness && (
            <Card id="ready" title="Ready to decide?" className="scroll-mt-20">
              {/* Missing items first, each with its assignment and the "Attach" control right under it. */}
              <ReadinessPanel r={readiness} actions={Object.fromEntries((tasks ?? []).filter((t: any) => t.status !== 'completed').map((t: any) => [String(t.source_key).replace(/^readiness:/, ''), (
                <div key={t.id} className="space-y-2">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <Link href={`/boardroom/app/actions?item=${t.id}#a-${t.id}`} className={linkCls}>Open assignment</Link>
                    {t.due_date && t.due_date < new Date().toISOString().slice(0, 10) ? <Badge status="overdue" /> : <Badge status={t.status} />}
                  </p>
                  {kindForAssignment(t.source_key) && (
                    <AttachForAssignment compact motionId={m.id} sourceKey={t.source_key} kind={kindForAssignment(t.source_key)!} motionTitle={m.title} ownerName={t.br_people?.name ?? null}
                      mode={s.org.is_demo ? (t.owner_id === s.person.id && DEMO_PAPERS[t.source_key] ? 'demo' : 'demo_hint') : (t.owner_id === s.person.id || s.can.manage) && (s.can.manage || s.can.gm || s.can.treasurer) ? 'real' : 'none'} />
                  )}
                </div>
              )]))} />
            </Card>
          )}
          <Card title="Who decides" action={pf.authority ? <Badge tone={pf.authority.tone}>{pf.authority.label}</Badge> : authorityNeedsLook ? <Badge tone={pf.status === 'conflicting_rules' || pf.status === 'discrepancy' ? 'red' : 'amber'}>{PF_STATUS_LABEL[pf.status] ?? sentence(label(pf.status))}</Badge> : undefined}>
            <FactTable rows={[
              { label: 'Decision maker', value: authority.decider, tone: unsettled ? 'red' : undefined },
              ...(qNeed ? [{ label: 'Quorum', value: `${qNeed} of ${inOffice}` }] : authority.quorum ? [{ label: 'Quorum', value: authority.quorum }] : []),
              ...(tr ? [{ label: authority.votes.some((v) => v.body === 'members') || authority.boardRole === 'recommends' ? 'Board vote (to recommend)' : 'Approval', value: sentence(thresholdLabel(tr)) }] : authority.votesNeeded ? [{ label: 'Approval', value: authority.votesNeeded }] : []),
              ...(yesAll != null ? [{ label: perPresent ? `If all ${inOffice} attend` : 'Votes needed', value: yesVotesText(tr, yesAll) }] : []),
              ...(tr?.kind === 'unanimous_in_office' ? [{ label: 'Votes needed', value: `All ${inOffice} consent in writing` }] : []),
              ...(yesBare != null ? [{ label: `If ${numberWord(qNeed!)} attend`, value: `${yesBare} yes ${yesBare === 1 ? 'vote' : 'votes'}` }] : []),
              ...authority.votes.filter((v) => v.body === 'members').map((v) => ({ label: 'Then the members decide', value: v.rule })),
            ]} />
            {!authority.settled && <p className="mt-3 text-sm text-[#8E3A28]">Not settled until the review records which provision governs.</p>}
            {perPresent && <p className="mt-3 text-[13px] text-[#6B675F]">Abstentions count against it.</p>}
            <Disclosure className="mt-3 border-t border-[#EFE9DE] pt-1" open={authorityNeedsLook} summary={authorityNeedsLook ? 'Review governing provisions' : 'View governing provisions'}>
              {authority.reason && <p className="mb-3 text-sm text-[#55534E]">{authority.reason}</p>}
              <PreflightPanel pf={pf} factValues={cleanFactValues(m.params?.fact_values, motionSubject(m.title, m.body)) ?? {}} motionId={live ? m.id : undefined} canAnswer={live && (s.can.manage || m.created_by === s.person.id)} canAccept={live && s.can.manage && m.created_by !== s.person.id && m.params?.elements_confirmed_by !== s.person.id} />
            </Disclosure>
          </Card>
          {m.result && (
            <Card title="Recorded result">
              <p className="text-[15px]">Recorded by {m.result.closedBy}, {fmtDateTime(m.decided_at)}{m.result.version ? `, on version ${m.result.version}` : ''}</p>
              {m.result.legal_review && <p className="mt-2 text-sm text-[#55534E]">Legal review recorded by {m.result.legal_review.by} before the result.</p>}
              {m.result.minutes_id && <p className="mt-2 text-sm"><Link className={linkCls} href={`/boardroom/app/meetings#minutes-${m.result.minutes_id}`}>Filed with the minutes</Link></p>}
              {m.result.names && seeFinalNames && <p className="mt-2 text-sm text-[#55534E]">Recorded by name for the minutes.</p>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

const DECIDER_SHORT: Record<string, string> = { board: 'Board', board_written_consent: 'Board, in writing', members: 'Members', members_maybe: 'Board, maybe members', management: 'Management', review: 'Not settled' };
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const numberWord = (n: number) => WORDS[n] ?? String(n);
