import Link from 'next/link';
import { getSession, votingDirectors } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { orgRules } from '@/lib/boardroom/motions';
import { quorumRequired } from '@/lib/boardroom/rules';
import { Badge, Card, Empty, PageHead, STATUS_TONE, fmtDate, fmtDateTime, label } from '@/components/boardroom/kit';
import CalendarSubscribe from '@/components/boardroom/CalendarSubscribe';
import { AgendaAdd, AttendanceToggle, MeetingCreate, MinutesDraft, MinutesItem } from '@/components/boardroom/MeetingsClient';

export const dynamic = 'force-dynamic';

export default async function Meetings() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const [{ data: meetings }, { data: minutes }, rules, voters] = await Promise.all([
    db.from('br_meetings').select('*, br_agenda_items(*), br_attendance(person_id, present), br_motions(id, title, status, restricted)').eq('org_id', O).order('starts_at', { ascending: false }).limit(12),
    db.from('br_minutes').select('*').eq('org_id', O).order('meeting_date', { ascending: false }),
    orgRules(O), votingDirectors(O),
  ]);
  const qRule = rules.find((r) => r.key === 'board_quorum')?.params.quorum;
  const qNeed = qRule ? quorumRequired(qRule, voters.length) : Math.floor(voters.length / 2) + 1;
  const now = Date.now();
  const upcoming = (meetings ?? []).filter((m) => new Date(m.starts_at).getTime() > now - 6 * 3600_000).reverse();
  const past = (meetings ?? []).filter((m) => new Date(m.starts_at).getTime() <= now - 6 * 3600_000);
  const visibleMinutes = (minutes ?? []).filter((m) => m.status === 'approved' || s.can.secretary);
  const notice = rules.find((r) => r.key === 'board_quorum');

  const MeetingCard = ({ m, open }: { m: any; open: boolean }) => {
    const items = (m.br_agenda_items as any[]).filter((a) => !a.restricted || s.can.restricted).sort((a, b) => a.ord - b.ord);
    const present = new Set((m.br_attendance as any[]).filter((a) => a.present).map((a) => a.person_id));
    const presentVoters = voters.filter((v) => present.has(v.id)).length;
    return (
      <Card id={`m-${m.id}`} title={<>{m.title} <span className="text-sm font-normal text-[#7A766C]">· {fmtDateTime(m.starts_at)}</span></>} action={<Badge tone={m.kind === 'executive' ? 'red' : 'gray'}>{m.kind}</Badge>}>
        <p className="text-sm text-[#5C5A55]">{m.location}</p>
        <div className="mt-4 grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B675F]">Agenda</p>
            {items.length === 0 ? <Empty>No agenda items yet.</Empty> : (
              <ol className="space-y-2">
                {items.map((a, i) => (
                  <li key={a.id} className="flex gap-3 rounded-lg border border-[#EFE9DE] p-3">
                    <span className="font-br-serif text-lg text-[#B08D57]">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{a.title} {a.restricted && <Badge tone="red">Executive session</Badge>}</p>
                      <p className="text-xs text-[#7A766C]">{label(a.kind)}{a.presenter ? ` · ${a.presenter}` : ''}</p>
                      {a.body && <p className="mt-1 text-sm text-[#5C5A55]">{a.body}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {(m.br_motions as any[]).filter((x) => !x.restricted || s.can.restricted).length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B675F]">Motions on this meeting</p>
                <ul className="space-y-1 text-sm">{(m.br_motions as any[]).filter((x) => !x.restricted || s.can.restricted).map((x) => <li key={x.id}><Link className="font-semibold hover:underline" href={`/boardroom/app/motions/${x.id}`}>{x.title}</Link> <Badge tone={STATUS_TONE[x.status]}>{x.status}</Badge></li>)}</ul>
              </div>
            )}
            {open && s.can.manage && <AgendaAdd meetingId={m.id} />}
          </div>
          <div className="lg:col-span-2">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B675F]">Attendance &amp; quorum</p>
            <p className={`mb-2 rounded-lg px-3 py-2 text-sm ${presentVoters >= qNeed ? 'bg-[#E7F0EA] text-[#2F5D45]' : 'bg-[#FBF1EE] text-[#8E3A28]'}`}>{presentVoters} of {voters.length} directors present · quorum is {qNeed} {presentVoters >= qNeed ? '✓' : '(not yet)'}</p>
            <ul className="space-y-1 text-sm">
              {voters.map((v) => <li key={v.id} className="flex items-center justify-between"><span>{v.name}</span>{s.can.manage ? <AttendanceToggle meetingId={m.id} personId={v.id} present={present.has(v.id)} /> : <span className="text-xs text-[#7A766C]">{present.has(v.id) ? 'present' : '—'}</span>}</li>)}
            </ul>
            {s.can.secretary && <MinutesDraft meetingId={m.id} />}
          </div>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Meetings & Minutes" title="Meetings"><div className="flex flex-wrap items-start gap-2">{s.realPerson && <CalendarSubscribe club={s.org.name} />}{s.can.manage && <MeetingCreate />}</div></PageHead>
      {notice && <p className="text-xs text-[#7A766C]">Notice rule: annual and special board meetings need notice at least 4 days ahead by mail, or 48 hours by phone or email (Board of Directors › Meetings).</p>}
      {upcoming.length === 0 ? <Empty>No upcoming meetings.</Empty> : upcoming.map((m) => <MeetingCard key={m.id} m={m} open />)}

      <Card title="Minutes" id="minutes">
        {visibleMinutes.length === 0 ? <Empty>No minutes yet.</Empty> : (
          <ul className="space-y-3">
            {visibleMinutes.map((m) => <MinutesItem key={m.id} m={m} canEdit={s.can.secretary} />)}
          </ul>
        )}
      </Card>
      {past.length > 0 && (
        <Card title="Past meetings">
          <ul className="divide-y divide-[#EFE9DE] text-sm">{past.map((m) => <li key={m.id} className="py-2">{m.title} · {fmtDate(m.starts_at)}</li>)}</ul>
        </Card>
      )}
    </div>
  );
}
