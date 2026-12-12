import Link from 'next/link';
import { getSession, votingDirectors } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { tallyFor } from '@/lib/boardroom/motions';
import { Badge, Card, consentCount, Empty, PageHead, STATUS_TONE, fmtDate, forDecision, label, sentence, usd, whenDecided } from '@/components/boardroom/kit';
import NewMotion from '@/components/boardroom/NewMotion';
import RoomVote from '@/components/boardroom/RoomVote';
import { CATEGORIES } from '@/lib/boardroom/preflight';
import { voteVisibility } from '@/lib/boardroom/voting';
import { PF_STATUS_LABEL } from '@/components/boardroom/PreflightPanel';
import { VoteVisibilityForm } from '@/components/boardroom/VotingClient';

export const dynamic = 'force-dynamic';
const CAT = Object.fromEntries(CATEGORIES);

export default async function Motions() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const [{ data: motions }, { data: meetings }] = await Promise.all([
    db.from('br_motions').select('*, br_meetings(starts_at)').eq('org_id', s.org.id).order('created_at', { ascending: false }),
    db.from('br_meetings').select('id, title, starts_at').eq('org_id', s.org.id).eq('status', 'scheduled').order('starts_at'),
  ]);
  const { data: held } = await db.from('br_meetings').select('id, title, starts_at').eq('org_id', s.org.id).neq('status', 'cancelled').lte('starts_at', new Date().toISOString()).order('starts_at', { ascending: false }).limit(24);
  const voters = await votingDirectors(s.org.id);
  const visible = (motions ?? []).filter((m) => !m.restricted || s.can.restricted);
  const withCounts = await Promise.all(visible.map(async (m) => ({ ...m, responded: m.status === 'open' ? (await tallyFor(m.id, m.version, m.method)).voted.size : null, atMeeting: m.method !== 'written_consent' && !!m.meeting_id })));
  const groups: [string, typeof withCounts][] = [
    ['Open', withCounts.filter((m) => m.status === 'open')],
    ['Drafts', withCounts.filter((m) => m.status === 'draft')],
    ['Decided', withCounts.filter((m) => !['open', 'draft'].includes(m.status))],
  ];
  return (
    <div className="space-y-6">
      <PageHead title="Motions & votes">{s.can.manage && <RoomVote voters={voters.map((v) => ({ id: v.id, name: v.name }))} meetings={(held ?? []).map((m) => ({ id: m.id, label: `${m.title} · ${fmtDate(m.starts_at)}` }))} categories={CATEGORIES as any} />}</PageHead>
      {(s.can.vote || s.can.manage || s.can.gm) && <NewMotion meetings={(meetings ?? []).map((m) => ({ id: m.id, label: `${m.title} · ${fmtDate(m.starts_at)}` }))} canRestricted={s.can.restricted} />}
      {groups.map(([title, list]) => (
        <Card key={title} title={title}>
          {list.length === 0 ? <Empty>None.</Empty> : (
            <ul className="divide-y divide-[#EFE9DE]">
              {list.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <Link href={`/boardroom/app/motions/${m.id}`} className="text-base font-semibold hover:underline">{m.title}</Link>
                    {m.restricted && <span className="ml-2"><Badge status="executive" /></span>}
                    <p className="mt-0.5 text-[13px] text-[#6B675F]">{CAT[m.category] ?? m.category}{m.amount_cents ? ` · ${usd(m.amount_cents)}` : ''} · {sentence(label(m.method))}{m.responded != null ? (m.atMeeting && m.method !== 'secret_ballot' ? ` · ${m.responded} of ${voters.length} advance indications (not votes)${(m as any).br_meetings?.starts_at ? ` · ${forDecision((m as any).br_meetings.starts_at).replace(/^For/, 'for')}` : ''}` : ` · ${m.method === 'written_consent' ? consentCount(m.responded, voters.length) : `${m.responded} of ${voters.length} responded`} · ${whenDecided(m.closes_at, (m as any).br_meetings?.starts_at)}`) : m.decided_at ? ` · ${fmtDate(m.decided_at)}` : ''}{m.version > 1 ? ` · version ${m.version}` : ''}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {m.preflight && m.status === 'draft' && (m.preflight.authority ? <Badge tone={m.preflight.authority.tone}>{m.preflight.authority.label}</Badge> : <Badge tone={STATUS_TONE[m.preflight.status]}>{PF_STATUS_LABEL[m.preflight.status] ?? label(m.preflight.status)}</Badge>)}
                    <Badge status={m.status === 'open' ? (m.method === 'written_consent' ? 'awaiting_consent' : m.atMeeting ? 'awaiting_meeting' : 'open') : m.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}
      {s.can.secretary && (
        <Card title="Who sees how directors voted">
          <p className="mb-4 text-[15px] text-[#55534E]">A club setting. Advance indications are non-binding and can invite lobbying before the meeting, so the default shows names only to the director, the president and the secretary. Everyone else, including the GM, sees counts.</p>
          <VoteVisibilityForm value={voteVisibility(s.org.settings)} />
        </Card>
      )}
    </div>
  );
}
