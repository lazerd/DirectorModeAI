import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { evaluateMotion, preflightFor } from '@/lib/boardroom/motions';
import { Badge, Card, PageHead, STATUS_TONE, fmtDateTime, label, usd } from '@/components/boardroom/kit';
import PreflightPanel from '@/components/boardroom/PreflightPanel';
import MotionControls from '@/components/boardroom/MotionControls';
import RoomVote from '@/components/boardroom/RoomVote';
import { CATEGORIES } from '@/lib/boardroom/preflight';

export const dynamic = 'force-dynamic';
const CAT = Object.fromEntries(CATEGORIES);

export default async function MotionPage({ params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', params.id).eq('org_id', s.org.id).maybeSingle();
  if (!m || (m.restricted && !s.can.restricted)) notFound();
  const [{ data: versions }, { data: meeting }, { data: recusals }, { data: nudges }] = await Promise.all([
    db.from('br_motion_versions').select('version, title, body, amount_cents, created_at').eq('motion_id', m.id).order('version', { ascending: false }),
    m.meeting_id ? db.from('br_meetings').select('id, title, starts_at').eq('id', m.meeting_id).maybeSingle() : Promise.resolve({ data: null }),
    db.from('br_recusals').select('person_id, reason').eq('motion_id', m.id),
    db.from('br_nudges').select('created_at, sent').eq('motion_id', m.id).order('created_at', { ascending: false }).limit(1),
  ]);
  const pf = m.status === 'draft' ? await preflightFor(s.org.id, m) : m.preflight ?? (await preflightFor(s.org.id, m));
  const ev = await evaluateMotion(m, m.status !== 'open');
  const isVoter = ev.voters.some((v) => v.id === s.person.id);
  const myChoice = m.method === 'secret_ballot' ? (ev.voted.has(s.person.id) ? 'cast' : null) : ev.choices.get(s.person.id) ?? null;
  const secret = m.method === 'secret_ballot';
  const recused = new Set((recusals ?? []).map((r) => r.person_id));
  const outcome = m.status === 'open' ? ev.result.outcome : m.status;
  const { data: att } = meeting ? await db.from('br_attendance').select('person_id').eq('meeting_id', meeting.id).eq('present', false) : { data: [] as any[] };
  const absent = new Set((att ?? []).map((a: any) => a.person_id));

  return (
    <div className="space-y-6">
      <Link href="/boardroom/app/motions" className="text-sm text-[#7A5C2E]">← Motions</Link>
      <PageHead eyebrow={`${CAT[m.category] ?? m.category} · ${label(m.method)}`} title={m.title}>
        <Badge tone={STATUS_TONE[m.status]}>{m.status}</Badge>
        {m.restricted && <Badge tone="red">Executive session</Badge>}
      </PageHead>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card title={<>Motion {m.version > 1 && <span className="text-sm font-normal text-[#7A766C]">· version {m.version}</span>}</>}>
            <p className="font-br-serif text-lg leading-relaxed">{m.body}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              {m.amount_cents != null && <div><dt className="text-[#7A766C]">Amount</dt><dd className="font-semibold">{usd(m.amount_cents)}</dd></div>}
              {meeting && <div><dt className="text-[#7A766C]">Meeting</dt><dd className="font-semibold">{meeting.title}, {fmtDateTime(meeting.starts_at)}</dd></div>}
              {m.closes_at && <div><dt className="text-[#7A766C]">Voting closes</dt><dd className="font-semibold">{fmtDateTime(m.closes_at)}</dd></div>}
              {m.params?.rationale && <div className="col-span-2"><dt className="text-[#7A766C]">Why</dt><dd>{m.params.rationale}</dd></div>}
            </dl>
            {(versions?.length ?? 0) > 1 && (
              <details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold text-[#7A5C2E]">Earlier versions</summary>
                {versions!.slice(1).map((v) => <div key={v.version} className="mt-2 rounded-md bg-[#FBF9F5] p-3"><p className="text-xs text-[#7A766C]">Version {v.version} · {fmtDateTime(v.created_at)}</p><p>{v.body}</p></div>)}
                <p className="mt-2 text-xs text-[#7A766C]">Votes on earlier versions are kept as history only. Directors vote again on the current text.</p>
              </details>
            )}
          </Card>

          {s.can.manage && ['draft', 'open'].includes(m.status) && m.method !== 'written_consent' && meeting && new Date(meeting.starts_at).getTime() <= Date.now() && (
            <Card title="Voted at the meeting?">
              <p className="mb-3 text-sm text-[#5C5A55]">If the board voted on this in the room, enter the vote here. It replaces any online votes, files the decision and closes the motion.</p>
              <RoomVote voters={ev.voters.map((v) => ({ id: v.id, name: v.name }))} meetings={[]} categories={CATEGORIES as any} motion={{ id: m.id, title: m.title, method: m.method }} />
            </Card>
          )}
          <MotionControls
            motion={{ id: m.id, status: m.status, version: m.version, method: m.method, title: m.title, body: m.body, amount: m.amount_cents ? String(m.amount_cents / 100) : '' }}
            canVote={isVoter && m.status === 'open'} myChoice={myChoice} canManage={s.can.manage} canEdit={s.can.manage || m.created_by === s.person.id}
            outstanding={ev.voters.length - ev.voted.size} lastNudge={nudges?.[0]?.created_at ?? null}
          />

          <Card title="Tally">
            <div className="grid grid-cols-4 gap-3 text-center">
              {(['yes', 'no', 'abstain', 'recuse'] as const).map((k) => (
                <div key={k} className="rounded-lg bg-[#FBF9F5] p-3"><p className="font-br-serif text-2xl font-semibold tabular-nums">{ev.tally[k]}</p><p className="text-xs uppercase tracking-wide text-[#7A766C]">{k}</p></div>
              ))}
            </div>
            <div className="mt-4 rounded-lg border border-[#EFE9DE] p-3 text-sm">
              <p><b>{ev.result.requiredYes}</b> yes vote{ev.result.requiredYes === 1 ? '' : 's'} needed{pf.threshold ? `: ${pf.threshold}` : ''}.</p>
              {ev.present != null && m.method !== 'written_consent' && <p className="mt-1 text-[#5C5A55]">{ev.present} of {ev.voters.length} directors present{ev.result.quorum.required ? `; quorum is ${ev.result.quorum.required}` : ''}.</p>}
              <p className="mt-1">Result so far: <Badge tone={STATUS_TONE[outcome]}>{label(outcome)}</Badge></p>
              {ev.result.notes.map((n, i) => <p key={i} className="mt-2 text-xs text-[#8A5A00]">{n}</p>)}
              {m.status === 'open' && meeting && m.method !== 'written_consent' && <p className="mt-2 text-xs text-[#5C5A55]">Directors can record their votes ahead of time. The motion is decided at the meeting: the chair records the result once attendance is taken.</p>}
            </div>
            <ul className="mt-4 divide-y divide-[#EFE9DE] text-sm">
              {ev.voters.map((v) => {
                const c = ev.choices.get(v.id);
                return (
                  <li key={v.id} className="flex items-center justify-between py-2">
                    <span>{v.name}{recused.has(v.id) && <span className="ml-2 text-xs text-[#8A5A00]">recused</span>}</span>
                    {secret ? <span className="text-xs text-[#7A766C]">{ev.voted.has(v.id) ? 'Ballot cast' : 'Not yet'}</span>
                      : c ? <Badge tone={c === 'yes' ? 'green' : c === 'no' ? 'red' : 'gray'}>{c}</Badge> : <span className="text-xs text-[#7A766C]">{m.result?.recordedFromMeeting && absent.has(v.id) ? 'Absent' : 'No response'}</span>}
                  </li>
                );
              })}
            </ul>
            {secret && <p className="mt-3 text-xs text-[#7A766C]">Secret ballot: ClubMode records who has voted separately from the choices, with no link between them, so no one (including administrators) can see how anyone voted.</p>}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card title="Preflight"><PreflightPanel pf={pf} /></Card>
          {m.result && (
            <Card title="Recorded result">
              <p className="text-sm">Closed by {m.result.closedBy} · {fmtDateTime(m.decided_at)}</p>
              {m.result.names && <p className="mt-2 text-xs text-[#5C5A55]">Recorded by name for the minutes.</p>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
