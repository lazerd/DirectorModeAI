import Link from 'next/link';
import { getSession, votingDirectors } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { orgRules } from '@/lib/boardroom/motions';
import { quorumRequired } from '@/lib/boardroom/rules';
import { Badge, Card, Empty, PageHead, fmtDate, fmtDateTime, label, linkCls, sentence } from '@/components/boardroom/kit';
import CalendarSubscribe from '@/components/boardroom/CalendarSubscribe';
import { AgendaAdd, MeetingCreate, MinutesDraft, MinutesItem } from '@/components/boardroom/MeetingsClient';
import KeepOutOfAi from '@/components/boardroom/KeepOutOfAi';
import { AttendanceMark, RsvpButtons } from '@/components/boardroom/VotingClient';
import { meetingStarted } from '@/lib/boardroom/voting';
import { minutesSummaryLine, minutesTopics } from '@/lib/boardroom/minutesSummary';

export const dynamic = 'force-dynamic';

export default async function Meetings() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const [{ data: meetings }, { data: minutes }, rules, voters, { data: decRows }] = await Promise.all([
    db.from('br_meetings').select('*, br_agenda_items(*), br_attendance(person_id, present, left_at), br_motions(id, title, status, restricted)').eq('org_id', O).order('starts_at', { ascending: false }).limit(12),
    db.from('br_minutes').select('*').eq('org_id', O).order('meeting_date', { ascending: false }),
    orgRules(O), votingDirectors(O),
    db.from('br_decisions').select('minutes_id, restricted').eq('org_id', O).eq('review_status', 'approved').not('minutes_id', 'is', null),
  ]);
  // Under each set of minutes: its topics and how many decisions it records (the heading already has the date).
  const decisionsBy = new Map<string, number>();
  for (const d of (decRows ?? []) as any[]) if (!d.restricted || s.can.restricted) decisionsBy.set(d.minutes_id, (decisionsBy.get(d.minutes_id) ?? 0) + 1);
  // RSVPs ("plans to attend") are separate from attendance, which is taken once a meeting starts.
  const meetingIds = (meetings ?? []).map((m) => m.id);
  const { data: rsvpRows } = meetingIds.length ? await db.from('br_rsvps').select('meeting_id, person_id, response').in('meeting_id', meetingIds) : { data: [] as any[] };
  const qRule = rules.find((r) => r.key === 'board_quorum')?.params.quorum;
  const qNeed = qRule ? quorumRequired(qRule, voters.length) : Math.floor(voters.length / 2) + 1;
  const now = Date.now();
  const upcoming = (meetings ?? []).filter((m) => new Date(m.starts_at).getTime() > now - 6 * 3600_000).reverse();
  const past = (meetings ?? []).filter((m) => new Date(m.starts_at).getTime() <= now - 6 * 3600_000);
  const visibleMinutes = (minutes ?? []).filter((m) => m.status === 'approved' || s.can.secretary);
  const notice = rules.find((r) => r.key === 'board_meeting_notice' && r.quote);

  const MeetingCard = ({ m, open }: { m: any; open: boolean }) => {
    const items = (m.br_agenda_items as any[]).filter((a) => !a.restricted || s.can.restricted).sort((a, b) => a.ord - b.ord);
    const started = meetingStarted(m);
    const attBy = new Map<string, 'present' | 'absent' | 'left'>((m.br_attendance as any[]).map((a) => [a.person_id, !a.present ? 'absent' : a.left_at ? 'left' : 'present']));
    const presentVoters = voters.filter((v) => attBy.get(v.id) === 'present').length;
    const rsvp = new Map<string, string>(((rsvpRows ?? []) as any[]).filter((r) => r.meeting_id === m.id).map((r) => [r.person_id, r.response]));
    // Older boards recorded "present" ahead of time; before the meeting that only means they planned to come.
    if (!started && rsvp.size === 0) for (const [pid, st] of Array.from(attBy)) if (st === 'present') rsvp.set(pid, 'attending');
    const planning = voters.filter((v) => rsvp.get(v.id) === 'attending').length;
    const RSVP_LABEL: Record<string, string> = { attending: 'plans to attend', not_attending: 'can’t attend', unsure: 'not sure' };
    return (
      <Card id={`m-${m.id}`} title={m.title} action={<span className="flex flex-wrap items-center gap-3">{(m.kind !== 'executive' || s.can.restricted) && <Link href={`/boardroom/app/meetings/${m.id}/packet`} className={`text-sm ${linkCls}`}>View board packet</Link>}{m.kind === 'executive' ? <Badge status="executive" /> : <Badge tone="gray">{sentence(m.kind)}</Badge>}</span>}>
        <p className="text-base font-semibold">{fmtDateTime(m.starts_at)}</p>
        <p className="text-sm text-[#55534E]">{m.location}</p>
        <div className="mt-4 grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <p className="mb-2 text-[13px] font-semibold text-[#6B675F]">Agenda</p>
            {items.length === 0 ? <Empty>No agenda items yet.</Empty> : (
              <ol className="space-y-2">
                {items.map((a, i) => (
                  <li key={a.id} className="flex gap-3 rounded-lg border border-[#EFE9DE] p-3">
                    <span className="font-br-serif text-lg text-[#7A5C2E]">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-base font-semibold">{a.title} {a.restricted && <Badge status="executive" />}{!a.restricted && <KeepOutOfAi kind="agenda" id={a.id} excluded={!!a.ai_excluded} canEdit={(s.can.manage || s.can.gm) && !s.org.is_demo} />}</p>
                      <p className="text-[13px] text-[#6B675F]">{sentence(label(a.kind))}{a.presenter ? `, ${a.presenter}` : ''}</p>
                      {a.body && <p className="mt-1 text-sm text-[#5C5A55]">{a.body}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {(m.br_motions as any[]).filter((x) => !x.restricted || s.can.restricted).length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-[13px] font-semibold text-[#6B675F]">Motions on this meeting</p>
                <ul className="space-y-2 text-[15px]">{(m.br_motions as any[]).filter((x) => !x.restricted || s.can.restricted).map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2"><Link className="font-semibold hover:underline" href={`/boardroom/app/motions/${x.id}`}>{x.title}</Link> <Badge status={x.status === 'open' && open ? 'awaiting_meeting' : x.status} /></li>)}</ul>
              </div>
            )}
            {open && s.can.manage && <AgendaAdd meetingId={m.id} />}
          </div>
          <div className="lg:col-span-2">
            {started ? (
              <>
                <p className="mb-2 text-[13px] font-semibold text-[#6B675F]">Attendance and quorum</p>
                <p className={`mb-2 rounded-lg px-3 py-2 text-sm ${presentVoters >= qNeed ? 'bg-[#E7F0EA] text-[#2F5D45]' : 'bg-[#FBF1EE] text-[#8E3A28]'}`}>{presentVoters} of {voters.length} directors present · quorum is {qNeed} {presentVoters >= qNeed ? '✓' : attBy.size ? '(not met)' : '(take attendance)'}</p>
                <ul className="space-y-1 text-sm">
                  {voters.map((v) => <li key={v.id} className="flex items-center justify-between gap-2"><span>{v.name}</span>{s.can.manage ? <AttendanceMark meetingId={m.id} personId={v.id} state={attBy.get(v.id) ?? null} /> : <span className="text-[13px] text-[#6B675F]">{attBy.get(v.id) === 'left' ? 'left during the meeting' : attBy.get(v.id) ?? 'not marked'}</span>}</li>)}
                </ul>
                <p className="mt-2 text-[13px] text-[#6B675F]">Mark a director “Left” if they leave before a vote. Quorum is rechecked for each vote.</p>
              </>
            ) : (
              <>
                <p className="mb-2 text-[13px] font-semibold text-[#6B675F]">Who plans to attend</p>
                <p className="mb-2 rounded-lg bg-[#F3F0EA] px-3 py-2 text-sm text-[#5C5A55]">{planning} of {voters.length} directors plan to attend · quorum is {qNeed}. Attendance is taken when the meeting starts; plans don’t count toward quorum.</p>
                {voters.some((v) => v.id === s.person.id) && <div className="mb-2"><RsvpButtons meetingId={m.id} current={rsvp.get(s.person.id) ?? null} /></div>}
                <ul className="space-y-1 text-sm">
                  {voters.map((v) => <li key={v.id} className="flex items-center justify-between"><span>{v.name}</span><span className="text-[13px] text-[#6B675F]">{RSVP_LABEL[rsvp.get(v.id) ?? ''] ?? 'no reply'}</span></li>)}
                </ul>
              </>
            )}
            {s.can.secretary && <MinutesDraft meetingId={m.id} />}
          </div>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Meetings and minutes" title="Meetings"><div className="flex flex-wrap items-start gap-2">{s.realPerson && <CalendarSubscribe club={s.org.name} />}{s.can.manage && <MeetingCreate />}</div></PageHead>
      {notice && <p className="text-[13px] text-[#6B675F]">Notice rule: “{notice.quote}”{notice.section_ref ? ` (${notice.section_ref})` : ''}</p>}
      {upcoming.length === 0 ? <Empty>No upcoming meetings.</Empty> : upcoming.map((m) => <MeetingCard key={m.id} m={m} open />)}

      <Card title="Minutes" id="minutes">
        {visibleMinutes.length === 0 ? <Empty>No minutes yet.</Empty> : (
          <ul className="space-y-3">
            {visibleMinutes.map((m) => <MinutesItem key={m.id} m={m} canEdit={s.can.secretary} canKeepOut={(s.can.secretary || s.can.gm) && !s.org.is_demo} summary={minutesSummaryLine(minutesTopics(m.body), decisionsBy.get(m.id) ?? 0)} />)}
          </ul>
        )}
      </Card>
      {past.length > 0 && (
        <Card title="Past meetings">
          <ul className="divide-y divide-[#EFE9DE] text-[15px]">{past.map((m) => <li key={m.id} className="flex flex-wrap justify-between gap-x-4 py-2.5"><span>{m.title}</span><span className="tabular-nums text-[#6B675F]">{fmtDate(m.starts_at)}</span></li>)}</ul>
        </Card>
      )}
    </div>
  );
}
