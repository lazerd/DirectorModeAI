import Link from 'next/link';
import { getSession, todayISO, votingDirectors } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { readinessFor, tallyFor } from '@/lib/boardroom/motions';
import { readinessLine } from '@/lib/boardroom/preflight';
import { Badge, Card, consentCount, Empty, fmtDate, forDecision, STATUS_TONE, label, meetingParts, SeatPips, usd, whenDecided } from '@/components/boardroom/kit';
import { AskBox, ConnectCard, PollCard } from '@/components/boardroom/HomeWidgets';
import { connectorMode } from '@/lib/boardroom/boundary';
import { setupSteps } from '@/lib/boardroom/onboarding';
import { assignmentsForVisitor } from '@/lib/boardroom/demo/visitor';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const [{ data: meetings }, { data: motions }, { data: actionRows }, { data: brief }, { data: polls }, { data: decisions }] = await Promise.all([
    db.from('br_meetings').select('id, title, starts_at, location, br_agenda_items(id, restricted)').eq('org_id', O).gte('starts_at', new Date(Date.now() - 3 * 3600_000).toISOString()).order('starts_at').limit(1),
    db.from('br_motions').select('id, title, body, status, params, method, version, closes_at, restricted, category, amount_cents, meeting_id, br_meetings(starts_at)').eq('org_id', O).eq('status', 'open').order('closes_at'),
    db.from('br_action_items').select('id, title, due_date, status, owner_id, motion_id, source_key, br_people(name)').eq('org_id', O).neq('status', 'completed').order('due_date'),
    s.can.finance ? db.from('br_briefs').select('id, insights, approved_at, br_fin_periods(label)').eq('org_id', O).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    db.from('br_polls').select('*').eq('org_id', O).order('created_at', { ascending: false }).limit(3),
    db.from('br_decisions').select('id, title, decided_on, status').eq('org_id', O).eq('review_status', 'approved').eq('restricted', false).order('decided_on', { ascending: false }).limit(5),
  ]);
  // Sample board: a visitor's own sample paper closes the matching assignment, for that visitor only.
  const actions = (await assignmentsForVisitor(O, s.org.is_demo, s.demoVisitor, (actionRows ?? []) as any[])).filter((a) => a.status !== 'completed');
  const voters = await votingDirectors(O);
  const iVote = voters.some((v) => v.id === s.person.id);
  const open = await Promise.all((motions ?? []).filter((m) => !m.restricted || s.can.restricted).map(async (m) => {
    const t = await tallyFor(m.id, m.version, m.method);
    // At a meeting, responses before the vote is recorded are advance indications, not votes. Written consent is a real vote.
    const advance = m.method !== 'written_consent' && !!m.meeting_id;
    return { ...m, advance, meetingStartsAt: (m.br_meetings as any)?.starts_at as string | undefined, votedCount: t.voted.size, iVoted: t.voted.has(s.person.id) };
  }));
  const today = todayISO();
  const mine = (actions ?? []).filter((a) => a.owner_id === s.person.id);
  const overdue = (actions ?? []).filter((a) => a.due_date && a.due_date < today);
  const pollData = await Promise.all((polls ?? []).map(async (p) => {
    const [{ data: turnout }, { data: answers }] = await Promise.all([db.from('br_poll_turnout').select('person_id').eq('poll_id', p.id), db.from('br_poll_answers').select('option').eq('poll_id', p.id)]);
    const counts: Record<string, number> = {};
    for (const a of answers ?? []) counts[a.option] = (counts[a.option] ?? 0) + 1;
    const answered = (turnout ?? []).some((t) => t.person_id === s.person.id);
    return { ...p, answered, responses: turnout?.length ?? 0, counts: answered || p.status !== 'open' || s.can.manage ? counts : null };
  }));
  const next = meetings?.[0];
  const needMe = open.filter((m) => iVote && !m.iVoted);
  const needVote = needMe.filter((m) => !m.advance);
  const needRead = needMe.filter((m) => m.advance);
  const onDocket = next ? open.filter((m) => m.meeting_id === next.id) : [];
  const elsewhere = open.filter((m) => !onDocket.includes(m));
  // What's still missing before the board can decide each docket motion: the same readiness the motion page and packet show.
  const docketMissing = new Map<string, string[]>(await Promise.all(onDocket.filter((m) => !m.restricted).map(async (m) => {
    const r = await readinessFor(O, { id: m.id, title: m.title, body: (m as any).body ?? '', category: m.category, amount_cents: m.amount_cents == null ? null : Number(m.amount_cents), params: (m as any).params, status: (m as any).status, method: m.method, meeting_id: m.meeting_id, restricted: m.restricted }).catch(() => null);
    return [m.id, (r?.items ?? []).filter((i) => i.state === 'missing' || i.state === 'not_confirmed').map(readinessLine)] as [string, string[]];
  })));
  const when = next ? meetingParts(next.starts_at) : null;
  const agendaCount = next ? (next.br_agenda_items as any[]).filter((a) => !a.restricted || s.can.restricted).length : 0;
  const setup = !s.org.is_demo ? (await setupSteps(s)).filter((x) => x.who === 'everyone' || s.can.manage) : [];
  // Optional steps (connecting your own AI) never count as unfinished setup.
  const setupLeft = setup.filter((x) => !x.done && !x.optional);
  const setupRequired = setup.filter((x) => !x.optional);
  // The "connect your AI" card: until this person connects or dismisses it, and only if the club allows personal AI.
  const { data: me } = s.realPerson ? await db.from('br_people').select('mcp_connected_at, connect_card_dismissed_at').eq('id', s.realPerson.id).maybeSingle() : { data: null };
  const showConnect = connectorMode(s.org) !== 'boardroom_only' && !(me as any)?.mcp_connected_at && (s.org.is_demo || !(me as any)?.connect_card_dismissed_at);

  return (
    <div className="space-y-6">
      {setupLeft.length > 0 && (
        <Link href="/boardroom/app/setup" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3D2B0] bg-[#F3EAD9] px-5 py-4 hover:border-[#B08D57]">
          <span><b>Finish setting up:</b> {setupRequired.length - setupLeft.length} of {setupRequired.length} done. Next: {setupLeft[0].title.toLowerCase()}.</span>
          <span className="rounded-lg bg-[#0B1B2B] px-3 py-1.5 text-sm font-semibold text-white">Continue</span>
        </Link>
      )}
      <header>
        <p className="font-br-serif text-[15px] text-[#8A6A3A]">{s.org.name}</p>
        <h1 className="mt-0.5 font-br-serif text-[34px] font-semibold leading-tight">Good {greeting()}{s.person.id ? `, ${s.person.name.split(' ')[0]}` : ''}.</h1>
        <p className="mt-1 text-[#5C5A55]">
          {/* Directors vote; the GM and other non-voting roles see what the board is waiting on from them instead. */}
          {iVote ? (
            <>
              {needVote.length ? <><b className="text-[#0B1B2B]">{needVote.length} vote{needVote.length === 1 ? '' : 's'} waiting on you.</b> </> : null}
              {needRead.length ? <><b className="text-[#0B1B2B]">{needRead.length} motion{needRead.length === 1 ? '' : 's'} to read before the meeting.</b> </> : null}
              {needMe.length ? null : 'You’re caught up on votes. '}
            </>
          ) : (mine.length ? <><b className="text-[#0B1B2B]">{mine.length} item{mine.length === 1 ? '' : 's'} the board is waiting on from you.</b> </> : 'Nothing is assigned to you right now. ')}
          {when ? `The board meets ${when.rel.toLowerCase()}.` : 'No meeting is scheduled.'}
        </p>
        {!iVote && mine.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {mine.slice(0, 4).map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
                <Link href={`/boardroom/app/actions?item=${a.id}#a-${a.id}`} className="font-semibold text-[#0B1B2B] hover:underline">{a.title}</Link>
                {a.due_date && <span className={`text-sm ${a.due_date < today ? 'font-semibold text-[#8E3A28]' : 'text-[#7A766C]'}`}>{a.due_date < today ? 'overdue, was due' : 'due'} {fmtDate(a.due_date)}</span>}
              </li>
            ))}
            {mine.length > 4 && <li><Link href="/boardroom/app/actions" className="text-sm font-semibold text-[#7A5C2E] hover:underline">See all {mine.length}</Link></li>}
          </ul>
        )}
      </header>

      {next && when ? (
        <section aria-label="Next meeting" className="overflow-hidden rounded-2xl bg-[#0B1B2B] text-white shadow-[0_12px_32px_-16px_rgba(11,27,43,0.55)]">
          <div className="grid md:grid-cols-[200px_1fr]">
            <div className="flex flex-row items-center gap-4 border-b border-white/10 px-6 py-5 md:flex-col md:items-start md:justify-center md:border-b-0 md:border-r md:py-7">
              <span className="font-br-serif text-[64px] font-semibold leading-none text-[#D8BE8C] md:text-[84px]">{when.day}</span>
              <span className="leading-snug">
                <span className="block font-semibold">{when.weekday}</span>
                <span className="block text-sm text-white/65">{when.month}, {when.time}</span>
                <span className="mt-2 inline-block rounded-full bg-[#B08D57]/20 px-2.5 py-0.5 text-xs font-semibold text-[#E6D0A6]">{when.rel}</span>
              </span>
            </div>
            <div className="px-6 py-6 md:px-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-br-serif text-2xl font-semibold">{next.title}</h2>
                  <p className="text-sm text-white/65">{next.location}, {agendaCount} agenda item{agendaCount === 1 ? '' : 's'}</p>
                </div>
                <Link href={`/boardroom/app/meetings/${next.id}/packet`} className="rounded-lg bg-[#B08D57] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#9A7843] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D8BE8C]">Open the board packet</Link>
              </div>
              {onDocket.length > 0 && (
                <div className="mt-6">
                  <h3 className="text-sm text-white/60">{forDecision(next.starts_at)}</h3>
                  <ul className="mt-2 space-y-3">
                    {onDocket.map((m) => (
                      <li key={m.id} className="rounded-xl bg-white/[0.06] px-4 py-3 ring-1 ring-white/10">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <Link href={`/boardroom/app/motions/${m.id}`} className="font-semibold hover:underline">{m.title}{m.amount_cents ? <span className="font-normal text-white/65">, {usd(m.amount_cents)}</span> : null}</Link>
                          <span className="text-xs text-white/60">{m.votedCount} of {voters.length} advance indications (not votes){iVote ? (m.iVoted ? ', including yours' : '') : ''}</span>
                        </div>
                        <SeatPips voted={m.votedCount} total={voters.length} advance={m.advance} dark className="mt-2.5" />
                        {(docketMissing.get(m.id) ?? []).length > 0 && (
                          <ul className="mt-2.5 space-y-1 text-[13px]">
                            {docketMissing.get(m.id)!.map((x) => <li key={x} className="flex items-start gap-2 text-[#F2C4B8]"><span aria-hidden className="mt-[3px] inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#A24936] text-[9px] font-bold text-white">!</span>{x}</li>)}
                          </ul>
                        )}
                        {iVote && !m.iVoted && <Link href={`/boardroom/app/motions/${m.id}`} className="mt-3 inline-block text-sm font-semibold text-[#E6D0A6] hover:underline">Read the motion</Link>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        <Empty>No meeting is scheduled. The secretary can add one under Meetings &amp; Minutes.</Empty>
      )}

      {showConnect && <ConnectCard club={s.org.name} demo={s.org.is_demo} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2"><AskBox /></div>
        <Card title={elsewhere.length ? 'Votes between meetings' : 'Votes'} action={<Link href="/boardroom/app/motions" className="text-sm font-semibold text-[#7A5C2E] hover:underline">All motions</Link>}>
          {elsewhere.length === 0 ? <p className="text-sm text-[#7A766C]">No other votes are open.</p> : (
            <ul className="space-y-4">
              {elsewhere.map((m) => (
                <li key={m.id}>
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/boardroom/app/motions/${m.id}`} className="text-sm font-semibold leading-snug hover:underline">{m.title}</Link>
                    {iVote && (m.iVoted ? <Badge tone="green">{m.advance ? 'Indicated' : 'Voted'}</Badge> : <Link href={`/boardroom/app/motions/${m.id}`} className="shrink-0 rounded-lg bg-[#0B1B2B] px-3 py-1 text-xs font-semibold text-white">{m.advance ? 'Read' : 'Vote'}</Link>)}
                  </div>
                  <SeatPips voted={m.votedCount} total={voters.length} advance={m.advance} consent={m.method === 'written_consent'} className="mt-2" />
                  <p className="mt-1.5 text-xs text-[#7A766C]">{label(m.method)}, {m.method === 'written_consent' ? consentCount(m.votedCount, voters.length) : `${m.votedCount} of ${voters.length} ${m.advance ? 'advance indications (not votes)' : 'voted'}`}, {whenDecided(m.closes_at, m.meetingStartsAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {brief && (
          <Card title={<>Treasurer’s Brief <span className="text-sm font-normal text-[#7A766C]">{(brief as any).br_fin_periods?.label}</span></>} className="lg:col-span-2" action={<Link href="/boardroom/app/financials" className="text-sm font-semibold text-[#7A5C2E] hover:underline">Full brief</Link>}>
            <ul className="space-y-3">
              {((brief.insights as any[]) ?? []).slice(0, 3).map((i) => (
                <li key={i.id} className="flex gap-3">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.severity === 'act' ? 'bg-[#A24936]' : i.severity === 'watch' ? 'bg-[#C9962E]' : 'bg-[#5B7B6A]'}`} />
                  <div><p className="text-sm font-semibold">{i.finding}</p><p className="text-sm text-[#5C5A55]">{i.action}</p></div>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Assignments" action={<Link href="/boardroom/app/actions" className="text-sm font-semibold text-[#7A5C2E] hover:underline">All assignments</Link>}>
          {overdue.length > 0 && <p className="mb-3 rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]"><b>{overdue.length}</b> overdue across the board.</p>}
          {mine.length === 0 ? <p className="text-sm text-[#7A766C]">Nothing assigned to you.</p> : (
            <ul className="space-y-2">{mine.map((a) => <li key={a.id} className="text-sm"><Link href={`/boardroom/app/actions?item=${a.id}#a-${a.id}`} className="font-semibold text-[#0B1B2B] hover:underline">{a.title}</Link><span className="block text-xs text-[#7A766C]">due {fmtDate(a.due_date)}</span></li>)}</ul>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Temperature checks" action={<span className="text-xs text-[#7A766C]">Non-binding and anonymous</span>}>
          {pollData.length === 0 ? <Empty>No temperature checks.</Empty> : <div className="space-y-4">{pollData.map((p) => <PollCard key={p.id} poll={p} canAnswer={iVote} canManage={s.can.manage} voters={voters.length} />)}</div>}
          <p className="mt-4 text-xs text-[#8A857B]">Temperature checks show where the board leans before a formal motion. They aren’t decisions, and who chose what is never stored.</p>
        </Card>
        <Card title="Recent decisions" action={<span className="flex gap-4"><Link href="/boardroom/app/decisions/in-force" className="text-sm font-semibold text-[#7A5C2E] hover:underline">What’s in force now</Link><Link href="/boardroom/app/decisions" className="text-sm font-semibold text-[#7A5C2E] hover:underline">Decision log</Link></span>}>
          <ul className="divide-y divide-[#EFE9DE]">
            {(decisions ?? []).map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
                <div><p className="text-sm font-semibold">{d.title}</p><p className="text-xs text-[#7A766C]">{fmtDate(d.decided_on)}</p></div>
                <Badge tone={STATUS_TONE[d.status]}>{label(d.status)}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function greeting() {
  const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Los_Angeles' }));
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}
