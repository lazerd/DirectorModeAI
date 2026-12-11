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

/**
 * A vote taken in the room, entered afterwards by the president or secretary. Works for a motion
 * already in Boardroom or one made from the floor (created here). By name (roll call / show of
 * hands) the record says how each director voted; a paper secret ballot records counts only.
 * Directors marked absent are recorded as not present at the meeting.
 */
export async function recordRoomVote(s: Session, b: any) {
  const db = getSupabaseAdmin();
  const voters = await votingDirectors(s.org.id);
  const ids = new Set(voters.map((v) => v.id));
  let m: any;
  if (b.id) {
    ({ data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).maybeSingle());
    if (!m) throw new Error('Not available.');
    if (!['draft', 'open'].includes(m.status)) throw new Error('This motion is already decided.');
    if (m.method === 'written_consent') throw new Error('Written consents are signed by each director in Boardroom, not recorded from a meeting.');
    if (!m.meeting_id) throw new Error('Link this motion to the meeting it was voted at first.');
  } else {
    if (!b.meeting_id) throw new Error('Pick the meeting where the vote was taken.');
    if (!String(b.title ?? '').trim() || !String(b.body ?? '').trim()) throw new Error('Give the motion a short name and the resolution as it was read.');
    const method = b.method === 'secret_ballot' ? 'secret_ballot' : 'roll_call';
    const amount = b.amount === '' || b.amount == null ? null : Math.round(Number(String(b.amount).replace(/[$,]/g, '')) * 100);
    const pf = await preflightFor(s.org.id, { category: b.category || 'general', amount_cents: amount, params: {}, method });
    const { data, error } = await db.from('br_motions').insert({
      org_id: s.org.id, meeting_id: b.meeting_id, title: String(b.title).slice(0, 200), body: String(b.body).slice(0, 5000), category: b.category || 'general',
      amount_cents: amount, method, status: 'draft', preflight: pf, params: { from_floor: true }, restricted: !!b.restricted && s.can.restricted,
      created_by: s.realPerson?.id ?? null, moved_by: ids.has(b.moved_by) ? b.moved_by : null, seconded_by: ids.has(b.seconded_by) ? b.seconded_by : null,
    }).select('*').single();
    if (error) throw error;
    await db.from('br_motion_versions').insert({ motion_id: data.id, version: 1, title: data.title, body: data.body, amount_cents: amount, created_by: s.realPerson?.id ?? null });
    m = data;
  }
  const { data: mt } = await db.from('br_meetings').select('id, starts_at').eq('id', m.meeting_id).eq('org_id', s.org.id).maybeSingle();
  if (!mt) throw new Error('That meeting isn’t on this board’s calendar.');
  if (new Date(mt.starts_at).getTime() > Date.now()) throw new Error('That meeting hasn’t started yet. Record the vote once it has been taken.');

  const choices: Record<string, string> = b.choices ?? {};
  const OK = ['yes', 'no', 'abstain', 'recuse', 'absent'];
  for (const [pid, c] of Object.entries(choices)) if (!ids.has(pid) || !OK.includes(c)) throw new Error('One of the votes isn’t for a voting director in office.');
  // Attendance follows the record: absent = not present; anyone with a vote was present.
  const att = voters.filter((v) => choices[v.id]).map((v) => ({ meeting_id: mt.id, person_id: v.id, present: choices[v.id] !== 'absent' }));
  if (att.length) await db.from('br_attendance').upsert(att, { onConflict: 'meeting_id,person_id' });

  if (m.status === 'draft') await db.from('br_motions').update({ status: 'open', opens_at: mt.starts_at }).eq('id', m.id);
  if (m.method === 'secret_ballot') {
    const n = (k: string) => Math.max(0, Math.min(500, Math.round(Number(b.counts?.[k]) || 0)));
    const rows = [...Array(n('yes')).fill('yes'), ...Array(n('no')).fill('no'), ...Array(n('abstain')).fill('abstain')].map((choice) => ({ motion_id: m.id, motion_version: m.version, choice }));
    if (!rows.length) throw new Error('Enter the ballot counts.');
    await db.from('br_ballots').delete().eq('motion_id', m.id).eq('motion_version', m.version);
    await db.from('br_ballots').insert(rows);
  } else {
    const rows = Object.entries(choices).filter(([, c]) => c !== 'absent').map(([pid, choice]) => ({ motion_id: m.id, motion_version: m.version, person_id: pid, choice, cast_at: mt.starts_at, recorded_by: s.realPerson?.id ?? null }));
    if (!rows.length) throw new Error('Record at least one director’s vote.');
    // The room's vote is the vote: it replaces anything clicked online for this version.
    await db.from('br_votes').delete().eq('motion_id', m.id).eq('motion_version', m.version);
    await db.from('br_votes').insert(rows);
    for (const r of rows.filter((r) => r.choice === 'recuse')) await db.from('br_recusals').upsert({ motion_id: m.id, person_id: r.person_id, reason: 'Recused at the meeting' });
  }
  const r = await closeMotion(s, m.id, true);
  if (r) await db.from('br_motions').update({ result: { ...r.result, closedBy: `${s.person.name}, from the vote taken at the meeting`, recordedFromMeeting: true } }).eq('id', m.id);
  return { id: m.id, ...(r ?? {}) };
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
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#111;line-height:1.5"><p>Hi ${p.name.split(' ')[0]},</p><p>The board is voting on <b>${escapeHtml(m.title)}</b>${m.closes_at ? ` and voting closes ${new Date(m.closes_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles' })}` : ''}. You haven't voted yet.</p><p><a href="${link}" style="background:#0f172a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Read the motion and vote</a></p><p style="color:#666;font-size:13px">Opening this link doesn't cast a vote. You'll sign in and confirm your vote on the motion page.</p></div>`,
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
