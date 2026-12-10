import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail } from '@/lib/email';
import { APP_URL } from '@/lib/appUrl';
import { evaluateVote, type Tally, type Threshold, type Quorum, type Method } from './rules';
import { runPreflight, type Category, type RuleRow } from './preflight';
import { votingDirectors, type Session } from './access';

/**
 * Motions and votes. The rules engine decides; this file moves the records:
 *  - a motion's text is versioned; changing it after anyone has voted starts a new version
 *    and earlier votes/consents stay only as history (acceptance case 18);
 *  - secret ballots store turnout and choices in tables with no link between them;
 *  - a vote is cast only by an authenticated POST from the portal, never by opening a link (case 17).
 */

export async function orgRules(orgId: string): Promise<RuleRow[]> {
  const { data } = await getSupabaseAdmin().from('br_rules').select('key, label, route, params, section_ref, quote, status').eq('org_id', orgId);
  return (data ?? []) as RuleRow[];
}

export async function preflightFor(orgId: string, m: { category: string; amount_cents: number | null; params: any; method: string }) {
  const rules = await orgRules(orgId);
  const voters = await votingDirectors(orgId);
  const { data: rec } = m.params?.motion_id ? await getSupabaseAdmin().from('br_recusals').select('person_id').eq('motion_id', m.params.motion_id) : { data: [] as any[] };
  return runPreflight({ category: m.category as Category, amount_cents: m.amount_cents, dues_pct: m.params?.dues_pct ?? null, method: m.method as Method, inOffice: voters.length, interested: rec?.length ?? 0 }, rules);
}

export async function tallyFor(motionId: string, version: number, method: string): Promise<{ tally: Tally; voted: Set<string>; choices: Map<string, string> }> {
  const db = getSupabaseAdmin();
  const tally: Tally = { yes: 0, no: 0, abstain: 0, recuse: 0 };
  const voted = new Set<string>();
  const choices = new Map<string, string>();
  if (method === 'secret_ballot') {
    const [{ data: turnout }, { data: ballots }] = await Promise.all([
      db.from('br_ballot_turnout').select('person_id').eq('motion_id', motionId).eq('motion_version', version),
      db.from('br_ballots').select('choice').eq('motion_id', motionId).eq('motion_version', version),
    ]);
    for (const t of turnout ?? []) voted.add(t.person_id);
    for (const b of ballots ?? []) (tally as any)[b.choice]++;
  } else {
    const { data } = await db.from('br_votes').select('person_id, choice').eq('motion_id', motionId).eq('motion_version', version);
    for (const v of data ?? []) { (tally as any)[v.choice]++; voted.add(v.person_id); choices.set(v.person_id, v.choice); }
  }
  return { tally, voted, choices };
}

export async function evaluateMotion(motion: any, closed = false) {
  const db = getSupabaseAdmin();
  const voters = await votingDirectors(motion.org_id);
  const { tally, voted, choices } = await tallyFor(motion.id, motion.version, motion.method);
  const pf = motion.preflight ?? (await preflightFor(motion.org_id, motion));
  const threshold: Threshold = motion.method === 'written_consent' ? { kind: 'unanimous_in_office' } : (pf.thresholdRule ?? { kind: 'majority_present' });
  const quorum: Quorum = pf.quorumRule ?? { kind: 'fraction_in_office', num: 1, den: 2, min: 2 };
  let present: number | null = null;
  if (motion.method !== 'written_consent') {
    if (motion.meeting_id) {
      const { data: att } = await db.from('br_attendance').select('person_id').eq('meeting_id', motion.meeting_id).eq('present', true);
      const vset = new Set(voters.map((v) => v.id));
      present = (att ?? []).filter((a) => vset.has(a.person_id)).length;
    } else present = voters.length; // electronic meeting with everyone participating
  }
  const result = evaluateVote({ method: motion.method, threshold, quorum, inOffice: voters.length, present, tally, closed });
  return { result, tally, voters, voted, choices, threshold, quorum, present };
}

export async function castVote(s: Session, motionId: string, choice: string, version: number) {
  if (!['yes', 'no', 'abstain', 'recuse'].includes(choice)) throw new Error('Invalid choice.');
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', motionId).eq('org_id', s.org.id).maybeSingle();
  if (!m) throw new Error('Not available.');
  if (m.status !== 'open') throw new Error('Voting on this motion is closed.');
  if (m.version !== version) throw new Error('The motion text changed since you opened it. Read the current version and vote again.');
  if (m.closes_at && new Date(m.closes_at) < new Date()) throw new Error('The voting window has ended.');
  const voters = await votingDirectors(s.org.id);
  if (!voters.some((v) => v.id === s.person.id)) throw new Error('Only voting directors in office can vote.');
  if (m.restricted && !s.can.restricted) throw new Error('Not available.');

  if (m.method === 'secret_ballot') {
    if (choice === 'recuse') throw new Error('Recusals are recorded openly, not by secret ballot.');
    const { error } = await db.from('br_ballot_turnout').insert({ motion_id: m.id, motion_version: m.version, person_id: s.person.id });
    if (error) throw new Error('You have already voted on this ballot.');
    await db.from('br_ballots').insert({ motion_id: m.id, motion_version: m.version, choice });
  } else {
    await db.from('br_votes').upsert({ motion_id: m.id, motion_version: m.version, person_id: s.person.id, choice, cast_at: new Date().toISOString() }, { onConflict: 'motion_id,motion_version,person_id' });
    if (choice === 'recuse') await db.from('br_recusals').upsert({ motion_id: m.id, person_id: s.person.id, reason: 'Recused when voting' });
  }
  // Only written consent closes itself (the moment it is unanimous, or once anyone declines).
  // A vote tied to a meeting is decided at the meeting: the chair records the result there.
  const ev = await evaluateMotion(m, false);
  if (m.method === 'written_consent' && (ev.result.outcome === 'carried' || (ev.result.outcome === 'failed' && !ev.result.canStillPass))) await closeMotion(s, m.id, false);
  return ev;
}

export async function closeMotion(s: Session, motionId: string, force = true) {
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', motionId).eq('org_id', s.org.id).maybeSingle();
  if (!m || m.status !== 'open') return null;
  if (m.meeting_id && m.method !== 'written_consent') {
    const { data: mt } = await db.from('br_meetings').select('starts_at').eq('id', m.meeting_id).maybeSingle();
    if (mt && new Date(mt.starts_at).getTime() > Date.now()) throw new Error('This motion is decided at its meeting. Record the result once the meeting has started and attendance is taken.');
  }
  const ev = await evaluateMotion(m, true);
  const status = ev.result.outcome === 'carried' ? 'carried' : ev.result.outcome === 'no_quorum' ? 'disputed' : 'failed';
  const result = {
    outcome: ev.result.outcome, tally: ev.tally, requiredYes: ev.result.requiredYes, inOffice: ev.voters.length, present: ev.present,
    notes: ev.result.notes, closedBy: force ? s.person.name : 'ClubMode, automatically, when the written consent was complete',
    names: m.method === 'secret_ballot' ? null : Object.fromEntries(ev.voters.map((v) => [v.name, ev.choices.get(v.id) ?? 'no response'])),
  };
  await db.from('br_motions').update({ status, result, decided_at: new Date().toISOString() }).eq('id', m.id);
  if (status === 'carried' || status === 'failed') {
    const { data: dec } = await db.from('br_decisions').insert({
      org_id: m.org_id, title: m.title, resolution: m.body, decided_on: new Date().toISOString().slice(0, 10),
      status: status === 'carried' ? 'adopted' : 'defeated', motion_id: m.id, tally: ev.tally, amount_cents: m.amount_cents,
      tags: [m.category], restricted: m.restricted, review_status: 'approved',
      rationale: m.params?.rationale ?? null,
    }).select('id').single();
    if (status === 'carried' && dec && m.params?.creates_action !== false) {
      await db.from('br_action_items').insert({ org_id: m.org_id, decision_id: dec.id, title: `Carry out: ${m.title}`, owner_id: m.params?.owner_id ?? null, budget_cents: m.amount_cents, due_date: m.params?.due_date ?? null });
    }
  }
  return { status, result };
}

/** Email the directors who haven't voted. Demo personas are never emailed. */
export async function nudgeNonVoters(s: Session, motionId: string) {
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', motionId).eq('org_id', s.org.id).maybeSingle();
  if (!m || m.status !== 'open') throw new Error('Only open motions can be nudged.');
  const ev = await evaluateMotion(m);
  const waiting = ev.voters.filter((v) => !ev.voted.has(v.id));
  let sent = 0, skipped = 0;
  for (const p of waiting) {
    const demo = p.is_demo_persona || /@example\.(com|org)$/.test(p.email);
    let ok = false;
    if (!demo) {
      const link = `${APP_URL}/boardroom/app/motions/${m.id}`;
      const r = await sendBilledEmail(null, {
        to: p.email, platformPaid: true, operational: true, fromName: `${s.org.name} Board`,
        subject: `Your vote is needed: ${m.title}`,
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#111;line-height:1.5"><p>Hi ${p.name.split(' ')[0]},</p><p>The board is voting on <b>${escapeHtml(m.title)}</b>${m.closes_at ? ` and voting closes ${new Date(m.closes_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}. You haven't voted yet.</p><p><a href="${link}" style="background:#0f172a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Read the motion and vote</a></p><p style="color:#666;font-size:13px">Opening this link doesn't cast a vote. You'll sign in and confirm your vote on the motion page.</p></div>`,
        text: `The board is voting on "${m.title}". You haven't voted yet. Read the motion and vote: ${link}\nOpening the link doesn't cast a vote.`,
      });
      ok = r.sent;
    }
    demo ? skipped++ : ok ? sent++ : skipped++;
    await db.from('br_nudges').insert({ motion_id: m.id, person_id: p.id, channel: 'email', sent: ok });
  }
  return { waiting: waiting.length, sent, skipped };
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
