import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { AS_COOKIE, ORG_COOKIE, audit, getSession, votingDirectors, type Session } from '@/lib/boardroom/access';
import { askTheClub } from '@/lib/boardroom/ask';
import { rosterNames } from '@/lib/boardroom/knowledge';
import { aiSafeText } from '@/lib/boardroom/boundary';
import { keepOutTicked } from '@/lib/boardroom/aiPolicy';
import { castVote, closeMotion, closeReadinessAssignments, nudgeNonVoters, preflightFor, recordLegalReview, recordRoomVote } from '@/lib/boardroom/motions';
import { mustBeRestricted } from '@/lib/boardroom/preflight';
import { cleanAi, cleanAnswers, cleanCategorySource, disciplineInText, isElementKey, motionSubject, reasonProblem, wordingKey } from '@/lib/boardroom/elements';
import { cleanAiNumbers, cleanFigureConfirmations, figureProposals } from '@/lib/boardroom/numbers';
import { gateTransition } from '@/lib/boardroom/gate';
import type { Preflight } from '@/lib/boardroom/preflight';
import { cleanBorrowing } from '@/lib/boardroom/borrowing';
import { cleanFactConfirmations, cleanFactValues, stampFactValues, FACT_KINDS, FACT_TITLES, type FactConfirmations, type FactKind } from '@/lib/boardroom/facts';
import { meetingStarted } from '@/lib/boardroom/voting';
import { committeeRecommendation, draftMinutes, extractDecisions, extractRules, memberCommunication, onboardingBrief, suggestCategory } from '@/lib/boardroom/generate';
import { parseSections } from '@/lib/boardroom/sections';
import { importFinancials, mergeStatementReports, revisionDiff } from '@/lib/boardroom/finImport';
import { isReferenceKind, REFERENCE_KINDS } from '@/lib/boardroom/reference';
import { buildBrief, capitalSnapshot, remapLines } from '@/lib/boardroom/brief';
import { fundingScenario, reservePlan } from '@/lib/boardroom/reserve';
import { ROLE_LABEL } from '@/lib/boardroom/access';
import { isPlatformOwnerEmail, platformOwnerEmails } from '@/lib/platformOwner';
import { sendBilledEmail } from '@/lib/email';
import { endSignins } from '@/lib/boardroom/accessOps';
import { sendInvite } from '@/lib/boardroom/onboarding';
import { DEMO_VISITOR_OPS, demoNotSavedMessage } from '@/lib/boardroom/demo/sample';
import { isSharedDemoEmail } from '@/lib/boardroom/demo/principal';
import { cleanScreenInput, isScreenKey, screenProtected, SCREEN_QUESTIONS } from '@/lib/boardroom/screen';
import { nextReceipts } from '@/lib/boardroom/receipt';

/** Switched off on the demo board for everyone but the platform owner. (Visitors are limited further by DEMO_VISITOR_OPS below.) */
const DEMO_LOCKED = new Set(['ai_exclude', 'club_delete', 'signin_code_policy', 'person_save', 'person_invite','role_end', 'doc_upload', 'rules_extract', 'rule_verify', 'reserve_settings', 'fin_import', 'fin_map', 'brief_stage', 'component_save', 'decision_status', 'minutes_archive', 'reference_upload']);

/**
 * Every Boardroom write goes through here: one authenticated POST with an `op`.
 * Each op checks the session's capabilities itself. Votes are cast only here, by a signed-in
 * director pressing a button: never by a GET, an email link, or the AI connector.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

class Denied extends Error {}
const outsideMeetingMsg = (s: Session) => s.org.state === 'CA'
  ? 'Pick the meeting this will be voted at. Outside a meeting, California law (Corp. Code §7211(b)) only allows board action by unanimous written consent.'
  : 'Pick the meeting this will be voted at, or use written consent. Outside a meeting, most states only allow board action by written consent of every director unless the club’s articles or bylaws allow less.';
const need = (ok: boolean, msg = 'You don’t have permission to do that.') => { if (!ok) throw new Denied(msg); };
const cents = (v: unknown) => (v === '' || v == null ? null : Math.round(Number(String(v).replace(/[$,]/g, '')) * 100));
/** Material-element answers and the AI's suggestions from the propose form. The AI's are kept only with the wording they were made for. */
const elementParams = (b: any) => ({ elements: cleanAnswers(b.elements), borrowing: cleanBorrowing(b.borrowing), ...(cleanCategorySource(b.category_source) ? { category_source: cleanCategorySource(b.category_source) } : {}), ...(b.ai_for && b.ai_for === wordingKey(b.title, b.body) ? { ai_elements: cleanAi(b.ai_elements), ai_for: b.ai_for, ...(cleanAiNumbers(b.ai_numbers) ? { ai_numbers: cleanAiNumbers(b.ai_numbers) } : {}) } : {}) });

/**
 * Confirmations of the parser's proposed readings (numbers.ts figureProposals), kept only for a proposal the
 * server finds in this exact wording. Who and when come from the session and the clock, never the browser.
 */
const figureParams = (s: Session, b: any) => {
  const subject = motionSubject(b.title, b.body);
  const keys = new Set(figureProposals(subject).map((p) => p.key));
  const at = new Date().toISOString();
  const out: Record<string, { basis: string; by: string | null; by_id: string | null; at: string }> = {};
  for (const [k, v] of Object.entries(cleanFigureConfirmations(b.figures) ?? {})) if (keys.has(k) && v.basis === subject) out[k] = { basis: subject, by: s.person.name || null, by_id: s.person.id || null, at };
  return Object.keys(out).length ? { figures: out } : {};
};

/**
 * Round 8: the material facts from the propose form. Values people entered are kept (cleaned); a confirmation is
 * kept only for a group whose facts, recomputed here, are exactly what the person saw (same signature). Who and
 * when come from the session and the clock. Returns the params to store and the preflight they give.
 */
type MotionDraft = { category: string; amount_cents: number | null; params: any; method: string; title?: string | null; body?: string | null };
async function withFacts(s: Session, base: MotionDraft, b: any): Promise<{ params: any; pf: Preflight }> {
  // Round 9: only values entered for this exact wording (stamped by the form); anything else is dropped, never carried over.
  const subject = motionSubject(base.title ?? null, base.body ?? null);
  const values = stampFactValues(screenFromBrowser(s, cleanFactValues(b.fact_values, subject), null), subject);
  const params0 = { ...(base.params ?? {}), ...(values ? { fact_values: values } : {}) };
  const pf0 = await preflightFor(s.org.id, { ...base, params: params0 });
  const asked = cleanFactConfirmations(b.facts) ?? {};
  const at = new Date().toISOString();
  const facts: FactConfirmations = {};
  for (const g of pf0.facts ?? []) if (asked[g.kind]?.sig === g.sig && !g.unknown.length && !g.disputes.length && !(g.pending ?? []).length) facts[g.kind] = { sig: g.sig, by: s.person.name || null, by_id: s.person.id || null, at };
  if (!Object.keys(facts).length) return { params: params0, pf: pf0 };
  const params = { ...params0, facts };
  return { params, pf: await preflightFor(s.org.id, { ...base, params }) };
}

/**
 * Round 10: the initial screen as the browser sent it. Only the answers and the reasons are accepted; who
 * accepted an override is set by the server alone (kept only while the answer and reason it accepted are
 * unchanged), and who answered is the session's person.
 */
function screenFromBrowser(s: Session, values: Record<string, any> | null, prev: Record<string, any> | null): Record<string, any> | null {
  if (!values?.screen) return values;
  const screen: Record<string, any> = cleanScreenInput(values.screen, prev);
  const changed = !prev || Object.keys(SCREEN_QUESTIONS).some((k) => prev[k] !== screen[k] || prev[`${k}_reason`] !== screen[`${k}_reason`]);
  if (changed || !screen.answered_by) screen.answered_by = s.person.id || s.person.name || 'unknown';
  return { ...values, screen };
}
/** Round 10: append (or supersede) the versioned authority record whenever the confirmed authority changes. */
function withReceipts(m: any, params: any, pf: Preflight, patch: Record<string, unknown> = {}): any {
  const merged = { ...m, ...patch, params };
  const r = nextReceipts(params?.authority_receipts, pf, { title: merged.title, body: merged.body, version: merged.version ?? null, amount_cents: merged.amount_cents ?? null, params }, new Date().toISOString());
  return r ? { ...params, authority_receipts: r } : params;
}

/**
 * Store a recomputed preflight on a draft or open motion. An open motion whose interpretation is no longer
 * resolved goes back to draft (voting paused) until it is resolved and reopened (gate.ts 'amend').
 */
async function storeGated(s: Session, m: any, patch: Record<string, unknown>, pf: Preflight) {
  const g = gateTransition('amend', pf, { status: m.status, restricted: (patch.restricted as boolean | undefined) ?? m.restricted });
  const paused = g.outcome === 'pause';
  // Round 10: the authority record travels with every recompute; a lapsed authority supersedes its receipt.
  const params0 = (patch.params as any) ?? m.params ?? {};
  const params = withReceipts(m, params0, pf, patch);
  if (params !== params0) patch = { ...patch, params };
  // A restriction answered Yes or Unsure on the screen locks executive session on (never off here).
  if (screenProtected(params?.fact_values?.screen) && !m.restricted && patch.restricted === undefined) patch = { ...patch, restricted: true };
  await getSupabaseAdmin().from('br_motions').update({ ...patch, preflight: pf, ...(paused ? { status: 'draft', opens_at: null, closes_at: null } : {}) }).eq('id', m.id);
  if (paused) await audit(s, 'motion_voting_paused', m.id, { reason: 'unresolved facts', blockers: g.blockers });
  return { paused, blockers: g.blockers };
}

type Handler = (s: Session, b: any) => Promise<unknown>;

/** "Keep out of AI" on a new record: the box on the form (boardroom_023). */
const keepOut = (b: any) => keepOutTicked(b?.ai_excluded);
const KEPT_OUT_MSG = 'This record is marked “Keep out of AI”, so Boardroom’s AI won’t read it. Turn that off on the record first if you want the AI to work with it.';

/**
 * The records that can be kept out of AI, and who may switch it: the same people who can edit that kind of record.
 * A restricted (executive-session) row is only reachable by someone allowed to see executive session.
 */
const AI_EXCLUDE: Record<string, { table: string; may: (s: Session) => boolean }> = {
  document: { table: 'br_documents', may: (s) => s.can.secretary || s.can.gm },
  minutes: { table: 'br_minutes', may: (s) => s.can.secretary || s.can.gm },
  decision: { table: 'br_decisions', may: (s) => s.can.secretary || s.can.gm },
  agenda: { table: 'br_agenda_items', may: (s) => s.can.manage || s.can.gm },
  motion: { table: 'br_motions', may: (s) => s.can.manage || s.can.gm },
  paper: { table: 'br_attachments', may: (s) => s.can.manage || s.can.gm || s.can.treasurer },
  reference: { table: 'br_reference_docs', may: (s) => s.can.treasurer || s.can.manage || s.can.gm },
};

const OPS: Record<string, Handler> = {
  async switch_org(s, b) {
    need(s.orgs.some((o) => o.id === b.org_id));
    (await cookies()).set(ORG_COOKIE, b.org_id, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
    (await cookies()).delete(AS_COOKIE);
    return { ok: true };
  },
  async act_as(s, b) {
    need(s.org.is_demo, 'Acting as someone else is only available on demo boards.');
    if (!b.person_id) { (await cookies()).delete(AS_COOKIE); return { ok: true }; }
    (await cookies()).set(AS_COOKIE, b.person_id, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 8 });
    return { ok: true };
  },

  async ask(s, b) {
    const q = String(b.question ?? '').trim().slice(0, 1000);
    if (!q) throw new Error('Ask a question.');
    return askTheClub(s, q);
  },

  /** "Require a sign-in code for everyone" (boardroom_024). The president, GM and administrators always need one. */
  async signin_code_policy(s, b) {
    need(s.can.manage || s.can.gm);
    if (s.org.is_demo) throw new Error('The sample club doesn’t use sign-in codes.');
    const db = getSupabaseAdmin();
    const { data: o } = await db.from('br_orgs').select('settings').eq('id', s.org.id).single();
    const on = b.require_all === true;
    await db.from('br_orgs').update({ settings: { ...((o?.settings as any) ?? {}), require_signin_code: on } }).eq('id', s.org.id);
    await audit(s, on ? 'signin_code_required_all' : 'signin_code_required_officers', s.org.id);
    return { ok: true, require_all: on };
  },

  /**
   * "Delete our club": the president or an administrator, real clubs only, typing the club's name. Every br_* row for
   * the club goes (they all hang off br_orgs with ON DELETE CASCADE), Boardroom keeps no uploaded files (uploads are
   * read to text and the file is dropped), connector sign-ins of people on no other club are revoked, a tombstone with
   * no contents is kept (br_deleted_orgs), and ClubMode is emailed.
   */
  async club_delete(s, b) {
    need(s.roles.some((r) => r.role === 'president' || r.role === 'admin'));
    if (s.org.is_demo) throw new Error('The sample club can’t be deleted.');
    const typed = String(b.confirm ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!typed || typed !== s.org.name.trim().replace(/\s+/g, ' ').toLowerCase()) throw new Error(`Type the club’s name exactly as shown (${s.org.name}) to confirm.`);
    const db = getSupabaseAdmin();
    const nowIso = new Date().toISOString();
    const { data: people } = await db.from('br_people').select('id, email').eq('org_id', s.org.id);
    const emails = Array.from(new Set((people ?? []).map((p) => String(p.email).trim().toLowerCase()).filter(Boolean)));
    const { error } = await db.from('br_orgs').delete().eq('id', s.org.id).eq('is_demo', false);
    if (error) throw new Error('Couldn’t delete the club. Nothing was deleted. Please try again or email support.');
    await db.from('br_deleted_orgs').insert({ org_id: s.org.id, name: s.org.name, deleted_at: nowIso, deleted_by: s.email });
    // Everyone on the deleted board: remembered devices forgotten, website sign-ins ended and ChatGPT/Claude connector
    // tokens revoked, at once (accessOps.endSignins). Boardroom access had already ended with the rows above.
    let tokens = 0;
    for (const email of emails) tokens += (await endSignins(db, email, nowIso)).tokens;
    const text = `${s.org.name} (${s.org.id}) deleted its Boardroom on ${nowIso} by ${s.email}. ${emails.length} people removed, ${tokens} connector sign-ins revoked. A tombstone row (id, name, time, who) is in br_deleted_orgs; nothing else was kept.`;
    for (const to of platformOwnerEmails()) {
      await sendBilledEmail(null, { to, platformPaid: true, operational: true, fromName: 'Boardroom', subject: `Boardroom deleted: ${s.org.name}`, html: `<p>${text.replace(/</g, '&lt;')}</p>`, text } as any).catch(() => {});
    }
    (await cookies()).delete(ORG_COOKIE);
    return { ok: true, deleted: true };
  },

  /** Keep one record out of every AI (or let AI read it again). */
  async ai_exclude(s, b) {
    const k = AI_EXCLUDE[String(b.kind)];
    if (!k) throw new Error('Unknown kind of record.');
    need(k.may(s));
    const db = getSupabaseAdmin();
    const hasRestricted = k.table !== 'br_documents' && k.table !== 'br_minutes' && k.table !== 'br_reference_docs';
    const { data: row } = await db.from(k.table).select(hasRestricted ? 'id, restricted' : 'id').eq('id', String(b.id ?? '')).eq('org_id', s.org.id).maybeSingle();
    if (!row || ((row as any).restricted && !s.can.restricted)) throw new Error('Not available.');
    const excluded = b.excluded === true || b.excluded === 'true';
    const { error } = await db.from(k.table).update({ ai_excluded: excluded }).eq('id', (row as any).id).eq('org_id', s.org.id);
    if (error) throw new Error('Couldn’t change that. Please try again.');
    await audit(s, excluded ? 'kept_out_of_ai' : 'returned_to_ai', (row as any).id, { kind: b.kind });
    return { ok: true, excluded };
  },

  /* ---------- motions ---------- */
  async motion_suggest(s, b) {
    // Wording that disciplines a member stays out of AI processing (boundary.ts), whatever kind is picked.
    if (disciplineInText(motionSubject(b.title, b.body))) throw new Error('This motion reads as disciplining a member, so it is kept out of AI processing. Choose the kind of action yourself.');
    // Round 10: before any AI call, the screen's restriction question must be answered No. Yes or Unsure is
    // protected handling (executive session, no AI); unanswered, ClubMode doesn't yet know it's safe to send.
    const restrict = b.fact_values?.screen?.restrict ?? b.screen_restrict ?? null;
    if (restrict !== 'no') throw new Error(restrict === 'yes' || restrict === 'unsure' ? 'You answered that this motion may restrict someone’s membership privileges, so it is kept out of AI processing (executive session). Choose the kind of action yourself.' : 'Answer the first-screen question about restricting anyone’s membership privileges (No) before using Classify with AI.');
    return suggestCategory(String(b.title ?? ''), String(b.body ?? ''));
  },
  async motion_preflight(s, b) {
    return (await withFacts(s, { category: b.category, amount_cents: cents(b.amount), params: { dues_pct: b.dues_pct === '' || b.dues_pct == null ? null : Number(b.dues_pct), ...elementParams(b), ...figureParams(s, b) }, method: b.method, title: b.title ?? null, body: b.body ?? null }, b)).pf;
  },
  /**
   * Round 8: enter, confirm or withdraw one group of material facts on a draft or open motion (contract, dues,
   * borrowing, lease, discipline, election, interested director). A confirmation is for exactly the facts shown
   * (recomputed here); an unknown or disputed fact can't be confirmed. Authority is recomputed and gated.
   */
  async motion_fact_confirm(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    need(!!m && (s.can.manage || m.created_by === s.person.id), 'Only the proposer, the president or the secretary can confirm these facts.');
    if (m.restricted && !s.can.restricted) throw new Error('Not available.');
    if (!['draft', 'open'].includes(m.status)) throw new Error('Only draft or open motions can be changed.');
    if (!(FACT_KINDS as string[]).includes(b.kind) || !['confirm', 'clear', 'values'].includes(b.answer)) throw new Error('Unknown facts.');
    const kind = b.kind as FactKind;
    const params: any = { ...(m.params ?? {}) };
    if (b.values !== undefined) {
      // Round 9: stored values for earlier wording are dropped; what is entered now is stamped with the current wording.
      const subject = motionSubject(m.title, m.body);
      const all = { ...(cleanFactValues(m.params?.fact_values, subject) ?? {}) };
      const raw = cleanFactValues({ [kind]: b.values });
      const v = stampFactValues(kind === 'screen' ? screenFromBrowser(s, raw, all.screen ?? null) : raw, subject)?.[kind];
      if (v) all[kind] = v; else delete all[kind];
      params.fact_values = all;
    }
    const facts: FactConfirmations = { ...(cleanFactConfirmations(m.params?.facts) ?? {}) };
    delete facts[kind];
    params.facts = facts;
    const pf0 = await preflightFor(s.org.id, { ...m, params });
    const g = pf0.facts?.find((x) => x.kind === kind);
    if (b.answer === 'confirm') {
      if (!g) throw new Error(`This motion has no ${FACT_TITLES[kind].toLowerCase()} facts to confirm.`);
      if (g.unknown.length || g.disputes.length) throw new Error(`Settle these first: ${[...g.disputes, ...g.unknown].join(' ')}`);
      if ((g.pending ?? []).length) throw new Error(`Answer these first: ${g.pending.join(' ')}`);
      if (b.sig && b.sig !== g.sig) throw new Error('These facts changed since you looked at them. Check them again.');
      facts[kind] = { sig: g.sig, by: s.person.name || null, by_id: s.person.id || null, at: new Date().toISOString() };
    }
    const pf = b.answer === 'confirm' ? await preflightFor(s.org.id, { ...m, params }) : pf0;
    const r = await storeGated(s, m, { params }, pf);
    await audit(s, b.answer === 'confirm' ? 'motion_facts_confirmed' : b.answer === 'clear' ? 'motion_facts_withdrawn' : 'motion_facts_entered', m.id, { kind, ...(g ? { facts: g.items.map((i) => `${i.label}: ${i.text}`) } : {}) });
    return { ok: true, ...r };
  },
  /** The proposer answers one material-element question on a draft or open motion; authority is recomputed. */
  async motion_elements(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    need(!!m && (s.can.manage || m.created_by === s.person.id), 'Only the proposer, the president or the secretary can confirm what this motion does.');
    if (!['draft', 'open'].includes(m.status)) throw new Error('Only draft or open motions can be changed.');
    if (!isElementKey(b.key) || !['yes', 'no', 'clear'].includes(b.answer)) throw new Error('Unknown question.');
    const elements = { ...cleanAnswers(m.params?.elements) };
    // Each answer is tied to the wording it was given for: the phrases that suggested it and the text itself.
    const reason = b.answer === 'no' && b.reason != null && String(b.reason).trim() ? String(b.reason).trim().slice(0, 1000) : null;
    if (reason && reasonProblem(reason)) throw new Error(reasonProblem(reason)!);
    // A new answer starts over: any earlier acceptance of an override was for the earlier answer (accepted_by is not carried).
    if (b.answer === 'clear') delete elements[b.key];
    else elements[b.key] = { answer: b.answer, evidence: String(b.evidence ?? ''), basis: motionSubject(m.title, m.body), ...(reason ? { reason } : {}) };
    const params = { ...(m.params ?? {}), elements, elements_confirmed_by: s.person.id || null };
    const pf = await preflightFor(s.org.id, { ...m, params });
    const g = await storeGated(s, m, { params }, pf);
    await audit(s, 'motion_element_answered', m.id, { element: b.key, answer: b.answer, ...(reason ? { reason } : {}) });
    return { ok: true, ...g };
  },
  /**
   * The secretary or president accepts a proposer's "No" against explicit wording (an override). Someone other
   * than the proposer, so one person can't both write "levy an assessment" and answer it away.
   */
  async motion_override_accept(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    need(!!m && s.can.manage, 'Only the president or the secretary can accept an override.');
    need(m.created_by !== s.person.id && m.params?.elements_confirmed_by !== s.person.id, 'The person who answered can’t also accept the override. Ask the other officer (president or secretary).');
    if (!['draft', 'open'].includes(m.status)) throw new Error('Only draft or open motions can be changed.');
    if (!isElementKey(b.key)) throw new Error('Unknown question.');
    const elements = { ...cleanAnswers(m.params?.elements) };
    const a = elements[b.key];
    if (!a || a.answer !== 'no' || !a.reason) throw new Error('There is no override to accept.');
    elements[b.key] = { ...a, accepted_by: s.person.name || s.person.id || 'officer' };
    const params = { ...(m.params ?? {}), elements };
    const pf = await preflightFor(s.org.id, { ...m, params });
    const g = await storeGated(s, m, { params }, pf);
    await audit(s, 'motion_override_accepted', m.id, { element: b.key, reason: a.reason });
    return { ok: true, ...g };
  },
  /**
   * Round 10: the secretary or president accepts a "No" on the initial screen against wording that states the
   * thing (an override with a substantive reason). Not the person who answered, and not the proposer.
   */
  async motion_screen_accept(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    need(!!m && s.can.manage, 'Only the president or the secretary can accept an override.');
    if (m.restricted && !s.can.restricted) throw new Error('Not available.');
    if (!['draft', 'open'].includes(m.status)) throw new Error('Only draft or open motions can be changed.');
    if (!isScreenKey(b.key)) throw new Error('Unknown question.');
    const subject = motionSubject(m.title, m.body);
    const all: any = { ...(cleanFactValues(m.params?.fact_values, subject) ?? {}) };
    const sc = all.screen;
    need(m.created_by !== s.person.id && sc?.answered_by !== s.person.id && sc?.answered_by !== s.person.name, 'The person who answered can’t also accept the override. Ask the other officer (president or secretary).');
    if (!sc || sc[b.key] !== 'no' || !sc[`${b.key}_reason`]) throw new Error('There is no override to accept.');
    const problem = reasonProblem(sc[`${b.key}_reason`]);
    if (problem) throw new Error(problem);
    all.screen = { ...sc, [`${b.key}_accepted_by`]: s.person.name || s.person.id || 'officer' };
    const params = { ...(m.params ?? {}), fact_values: stampFactValues(all, subject) };
    // The screen's confirmation was for the facts before the acceptance.
    const facts: FactConfirmations = { ...(cleanFactConfirmations(m.params?.facts) ?? {}) };
    delete facts.screen;
    params.facts = facts;
    const pf = await preflightFor(s.org.id, { ...m, params });
    const g = await storeGated(s, m, { params }, pf);
    await audit(s, 'motion_screen_override_accepted', m.id, { question: SCREEN_QUESTIONS[b.key as keyof typeof SCREEN_QUESTIONS], reason: sc[`${b.key}_reason`] });
    return { ok: true, ...g };
  },
  /**
   * Confirm (or withdraw) the parser's proposed reading of figures on a draft or open motion: "Total: 4 × $2,000 =
   * $8,000". Recorded with who and when, for the exact wording; a later edit to the wording lapses it.
   */
  async motion_figure_confirm(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    need(!!m && (s.can.manage || m.created_by === s.person.id), 'Only the proposer, the president or the secretary can confirm these figures.');
    if (m.restricted && !s.can.restricted) throw new Error('Not available.');
    if (!['draft', 'open'].includes(m.status)) throw new Error('Only draft or open motions can be changed.');
    const subject = motionSubject(m.title, m.body);
    const proposal = figureProposals(subject).find((p) => p.key === b.key);
    if (!proposal) throw new Error('That reading no longer matches the motion’s wording. Check the figures again.');
    const figures = { ...(cleanFigureConfirmations(m.params?.figures) ?? {}) };
    if (b.answer === 'clear') delete figures[proposal.key];
    else figures[proposal.key] = { basis: subject, by: s.person.name || null, by_id: s.person.id || null, at: new Date().toISOString() };
    const params = { ...(m.params ?? {}), figures };
    const pf = await preflightFor(s.org.id, { ...m, params });
    const g = await storeGated(s, m, { params }, pf);
    await audit(s, b.answer === 'clear' ? 'motion_figures_withdrawn' : 'motion_figures_confirmed', m.id, { reading: proposal.message, phrase: proposal.phrase });
    return { ok: true, ...g };
  },
  /** The proposer answers the borrowing questions (operating-line exception) on a draft or open motion. */
  async motion_borrowing(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    need(!!m && (s.can.manage || m.created_by === s.person.id), 'Only the proposer, the president or the secretary can answer these.');
    if (!['draft', 'open'].includes(m.status)) throw new Error('Only draft or open motions can be changed.');
    const params = { ...(m.params ?? {}), borrowing: cleanBorrowing(b.borrowing) };
    const pf = await preflightFor(s.org.id, { ...m, params });
    const g = await storeGated(s, m, { params }, pf);
    await audit(s, 'motion_borrowing_answered', m.id, { borrowing: params.borrowing });
    return { ok: true, ...g };
  },
  async motion_create(s, b) {
    need(s.can.vote || s.can.manage || s.can.gm, 'Only directors, the secretary or the GM can propose motions.');
    const db = getSupabaseAdmin();
    if (b.method !== 'written_consent' && !b.meeting_id) throw new Error(outsideMeetingMsg(s));
    // Member discipline is always executive session: restricted on the server, whatever the form sent.
    // Discipline by its wording too ("Suspend member John Doe" filed as General business).
    const forced = mustBeRestricted(b.category) || disciplineInText(motionSubject(b.title, b.body));
    if (forced) need(s.can.restricted, 'Member discipline is handled in executive session. Ask the president or secretary to propose it.');
    const params0 = { dues_pct: b.dues_pct === '' || b.dues_pct == null ? null : Number(b.dues_pct), rationale: b.rationale || null, ...elementParams(b), ...figureParams(s, b), ...(b.elements ? { elements_confirmed_by: s.person.id || null } : {}), ...(forced ? { discipline: true, no_ai: true } : {}) };
    // Authority is recomputed here from the wording and fields as saved: any preflight or status the browser sent is
    // ignored. Fact confirmations count only for exactly the facts recomputed here (withFacts).
    const { params, pf } = await withFacts(s, { category: b.category, amount_cents: cents(b.amount), params: params0, method: b.method, title: b.title ?? null, body: b.body ?? null }, b);
    const restrictedNow = forced || !!pf.restricted || (!!b.restricted && s.can.restricted);
    if (screenProtected(params?.fact_values?.screen)) params.no_ai = true;
    if (pf.restricted && !forced) need(s.can.restricted, 'Member discipline is handled in executive session. Ask the president or secretary to propose it.');
    const g = gateTransition('save', pf, { status: 'draft', restricted: restrictedNow });
    const { data, error } = await db.from('br_motions').insert({
      org_id: s.org.id, meeting_id: b.meeting_id || null, title: String(b.title).slice(0, 200), body: String(b.body).slice(0, 5000),
      category: b.category, amount_cents: cents(b.amount), method: b.method, status: 'draft', preflight: pf, params: withReceipts({ title: b.title, body: b.body, version: 1, amount_cents: cents(b.amount) }, params, pf),
      restricted: restrictedNow, created_by: s.person.id || null, moved_by: s.person.id || null,
    }).select('id').single();
    if (error) throw error;
    await db.from('br_motion_versions').insert({ motion_id: data.id, version: 1, title: b.title, body: b.body, amount_cents: cents(b.amount), created_by: s.person.id || null });
    await audit(s, 'motion_created', data.id, { title: b.title, ...(params.figures ? { figures_confirmed: Object.keys(params.figures) } : {}) });
    // Saved as a draft either way; unresolved facts keep it from going further (gate.ts 'save').
    return { id: data.id, ...(g.blockers.length ? { blockers: g.blockers } : {}) };
  },
  async motion_amend(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    if (m && m.method !== 'written_consent' && !m.meeting_id) throw new Error(outsideMeetingMsg(s));
    need(!!m && (s.can.manage || m.created_by === s.person.id));
    if (!['draft', 'open'].includes(m.status)) throw new Error('Only draft or open motions can be amended.');
    const version = m.version + 1;
    await db.from('br_motion_versions').insert({ motion_id: m.id, version, title: b.title, body: b.body, amount_cents: cents(b.amount), created_by: s.person.id || null });
    let pf = await preflightFor(s.org.id, { category: m.category, amount_cents: cents(b.amount), params: m.params, method: m.method, title: b.title ?? null, body: b.body ?? null });
    // A kind "Classify with AI" chose is withdrawn when the amended wording no longer supports it: store the kind it reverts to.
    let category = m.category, params = m.params;
    if (pf.kind?.reverted) {
      category = pf.kind.effective;
      params = { ...(m.params ?? {}), category_source: { by: m.params?.category_source?.prev_by ?? 'user', category } };
      pf = await preflightFor(s.org.id, { category, amount_cents: cents(b.amount), params, method: m.method, title: b.title ?? null, body: b.body ?? null });
    }
    // Amended wording that now disciplines a member makes the motion restricted (never the reverse here).
    const nowRestricted = m.restricted || pf.restricted || disciplineInText(motionSubject(b.title, b.body));
    // An open motion whose new wording leaves anything unresolved goes back to draft: voting can't continue on it.
    const g = await storeGated(s, m, { title: b.title, body: b.body, amount_cents: cents(b.amount), version, category, params, ...(nowRestricted && !m.restricted ? { restricted: true } : {}) }, pf);
    await audit(s, 'motion_amended', m.id, { version, note: 'Earlier votes stay as history; directors vote again on the new text.' });
    return { version, ...g };
  },
  async motion_open(s, b) {
    need(s.can.manage, 'The president or secretary opens voting.');
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    if (m.status !== 'draft') throw new Error('Already opened.');
    // Recomputed from the motion as stored: every unresolved fact (Needs review, an unaccepted override, a
    // discrepancy, an uncapped commitment, an unconfirmed figure, discipline not restricted) keeps voting closed.
    const pf = await preflightFor(s.org.id, m);
    const g = gateTransition('open', pf, m);
    if (!g.ok) throw new Error(g.message!);
    if (pf.route === 'delegated') throw new Error('This is within management’s delegated authority; no board vote is needed.');
    if (!pf.methodOk) throw new Error(pf.unresolved.join(' '));
    const closes = b.closes_at ? new Date(b.closes_at).toISOString() : new Date(Date.now() + 5 * 86400000).toISOString();
    await db.from('br_motions').update({ status: 'open', preflight: pf, opens_at: new Date().toISOString(), closes_at: closes }).eq('id', m.id);
    await audit(s, 'motion_opened', m.id);
    return { ok: true };
  },
  async vote(s, b) {
    const ev = await castVote(s, b.id, b.choice, Number(b.version));
    if (!ev.duplicate) await audit(s, ev.advance ? 'advance_indication' : 'vote_cast', b.id, { version: b.version, method: 'portal' }); // the choice itself is not logged here
    return { outcome: ev.result.outcome, duplicate: ev.duplicate, advance: ev.advance };
  },
  async motion_record_room(s, b) {
    need(s.can.manage, 'The president or secretary records votes taken at a meeting.');
    const r = await recordRoomVote(s, b);
    await audit(s, 'room_vote_recorded', r.id, { status: (r as any).status ?? null });
    return r;
  },
  async motion_close(s, b) { need(s.can.manage); const r = await closeMotion(s, b.id, true); await audit(s, 'motion_closed', b.id, r ?? {}); return r; },
  async motion_withdraw(s, b) {
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_motions').select('created_by, status').eq('id', b.id).eq('org_id', s.org.id).single();
    need(!!m && (s.can.manage || m.created_by === s.person.id));
    if (m!.status === 'withdrawn') return { ok: true, duplicate: true };
    if (!['draft', 'open'].includes(m!.status)) throw new Error('A decided motion can’t be withdrawn. Rescind or amend it by a new motion.');
    await db.from('br_motions').update({ status: 'withdrawn', decided_at: new Date().toISOString() }).eq('id', b.id).in('status', ['draft', 'open']);
    await closeReadinessAssignments(b.id, 'Closed when the motion was withdrawn.');
    await audit(s, 'motion_withdrawn', b.id);
    return { ok: true };
  },
  async nudge(s, b) { need(s.can.manage); const r = await nudgeNonVoters(s, b.id); await audit(s, 'nudged', b.id, r); return r; },
  async motion_legal_review(s, b) {
    need(s.can.secretary, 'The president or secretary records the legal review.');
    const r = await recordLegalReview(s, b);
    await audit(s, 'legal_review_recorded', b.id, { provision: r.provision_key ?? null });
    return r;
  },
  async vote_visibility(s, b) {
    need(s.can.secretary, 'The president or secretary sets who sees how directors voted.');
    const advance = ['officers', 'directors', 'self'].includes(b.advance) ? b.advance : 'officers';
    const final = ['everyone', 'directors'].includes(b.final) ? b.final : 'everyone';
    const db = getSupabaseAdmin();
    const { data: o } = await db.from('br_orgs').select('settings').eq('id', s.org.id).single();
    await db.from('br_orgs').update({ settings: { ...(o?.settings ?? {}), vote_visibility: { advance, final } } }).eq('id', s.org.id);
    await audit(s, 'vote_visibility_set', s.org.id, { advance, final });
    return { advance, final };
  },
  async recuse(s, b) {
    const db = getSupabaseAdmin();
    await db.from('br_recusals').upsert({ motion_id: b.id, person_id: s.person.id, reason: String(b.reason ?? '').slice(0, 300) || null });
    await audit(s, 'recused', b.id);
    return { ok: true };
  },

  /* ---------- polls ---------- */
  async poll_create(s, b) {
    need(s.can.vote || s.can.manage);
    const options = String(b.options ?? '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 6);
    const { data } = await getSupabaseAdmin().from('br_polls').insert({ org_id: s.org.id, question: String(b.question).slice(0, 300), options: options.length >= 2 ? options : ['Support', 'Neutral', 'Oppose'], anonymous: b.anonymous !== false, created_by: s.person.id || null, closes_at: b.closes_at || null }).select('id').single();
    return data;
  },
  async poll_answer(s, b) {
    need(s.can.vote, 'Only voting directors answer temperature checks.');
    const db = getSupabaseAdmin();
    const { data: p } = await db.from('br_polls').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    if (p.status !== 'open') throw new Error('This check is closed.');
    if (!(p.options as string[]).includes(b.option)) throw new Error('Pick one of the options.');
    const { error } = await db.from('br_poll_turnout').insert({ poll_id: p.id, person_id: s.person.id });
    if (error) throw new Error('You already answered.');
    await db.from('br_poll_answers').insert({ poll_id: p.id, option: b.option, person_id: p.anonymous ? null : s.person.id });
    return { ok: true };
  },
  async poll_close(s, b) { need(s.can.manage); await getSupabaseAdmin().from('br_polls').update({ status: 'closed' }).eq('id', b.id).eq('org_id', s.org.id); return { ok: true }; },

  /* ---------- meetings & minutes ---------- */
  async meeting_create(s, b) {
    need(s.can.manage);
    const { data } = await getSupabaseAdmin().from('br_meetings').insert({ org_id: s.org.id, kind: b.kind || 'regular', title: b.title || 'Board Meeting', starts_at: new Date(b.starts_at).toISOString(), location: b.location || null }).select('id').single();
    await audit(s, 'meeting_created', data!.id);
    return data;
  },
  async agenda_add(s, b) {
    need(s.can.manage);
    const db = getSupabaseAdmin();
    const { count } = await db.from('br_agenda_items').select('id', { count: 'exact', head: true }).eq('meeting_id', b.meeting_id);
    await db.from('br_agenda_items').insert({ org_id: s.org.id, meeting_id: b.meeting_id, ord: (count ?? 0) + 1, title: b.title, kind: b.kind || 'discussion', presenter: b.presenter || null, body: b.body || null, restricted: !!b.restricted, ai_excluded: keepOut(b) });
    return { ok: true };
  },
  async attendance(s, b) {
    need(s.can.manage);
    const db = getSupabaseAdmin();
    const { data: mt } = await db.from('br_meetings').select('starts_at, status').eq('id', b.meeting_id).eq('org_id', s.org.id).maybeSingle();
    if (!mt) throw new Error('Not available.');
    // Attendance is a fact of the meeting. Before it starts, directors RSVP instead.
    if (!meetingStarted(mt)) throw new Error('Attendance is taken once the meeting has started. Until then, directors say whether they plan to attend.');
    const state = b.state ?? (b.present ? 'present' : 'absent'); // present | absent | left
    const now = new Date().toISOString();
    await db.from('br_attendance').upsert({ meeting_id: b.meeting_id, person_id: b.person_id, present: state !== 'absent', left_at: state === 'left' ? now : null, marked_at: now, marked_by: s.realPerson?.id ?? null }, { onConflict: 'meeting_id,person_id' });
    await audit(s, 'attendance_marked', b.meeting_id, { person: b.person_id, state });
    return { ok: true };
  },
  async rsvp(s, b) {
    const db = getSupabaseAdmin();
    const pid = b.person_id && b.person_id !== s.person.id ? (need(s.can.manage), String(b.person_id)) : s.person.id;
    need(!!pid, 'RSVPs are for board members.');
    const { data: mt } = await db.from('br_meetings').select('id').eq('id', b.meeting_id).eq('org_id', s.org.id).maybeSingle();
    if (!mt) throw new Error('Not available.');
    const response = ['attending', 'not_attending', 'unsure'].includes(b.response) ? b.response : 'attending';
    await db.from('br_rsvps').upsert({ meeting_id: mt.id, person_id: pid, response, responded_at: new Date().toISOString() }, { onConflict: 'meeting_id,person_id' });
    return { ok: true, response };
  },
  async minutes_draft(s, b) {
    need(s.can.secretary);
    const db = getSupabaseAdmin();
    const { data: mt } = await db.from('br_meetings').select('*').eq('id', b.meeting_id).eq('org_id', s.org.id).single();
    const voters = await votingDirectors(s.org.id);
    const { data: att } = await db.from('br_attendance').select('person_id, present').eq('meeting_id', mt.id);
    const present = new Set((att ?? []).filter((a) => a.present).map((a) => a.person_id));
    const { data: motions } = await db.from('br_motions').select('title, body, status, result, method, restricted, ai_excluded').eq('meeting_id', mt.id);
    const r = await draftMinutes({
      org: s.org.name, title: mt.title, date: new Date(mt.starts_at).toLocaleDateString('en-US', { dateStyle: 'long' }),
      attendees: voters.filter((v) => present.has(v.id)).map((v) => v.name), absent: voters.filter((v) => !present.has(v.id)).map((v) => v.name),
      // Individual votes never go to an AI: the secretary adds a roll call to the draft by hand.
      notes: aiSafeText(String(b.notes ?? ''), await rosterNames(s.org.id)), motions: (motions ?? []).filter((m) => !m.restricted && !m.ai_excluded).map((m) => ({ title: m.title, body: m.body, status: m.status, tally: (m.result as any)?.tally, method: m.method })),
    });
    const { data } = await db.from('br_minutes').insert({ org_id: s.org.id, meeting_id: mt.id, meeting_date: mt.starts_at.slice(0, 10), title: `${mt.title}, ${new Date(mt.starts_at).toLocaleDateString('en-US', { dateStyle: 'long' })}`, body: r.text, status: 'draft' }).select('id').single();
    await audit(s, 'minutes_drafted', data!.id);
    return { id: data!.id };
  },
  async minutes_save(s, b) {
    need(s.can.secretary);
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_minutes').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    if (m.status === 'approved') {
      // Approved minutes are corrected by a new version, never edited in place.
      const { data } = await db.from('br_minutes').insert({ org_id: s.org.id, meeting_id: m.meeting_id, meeting_date: m.meeting_date, title: m.title, body: String(b.body), status: 'draft', version: m.version + 1, ai_excluded: !!m.ai_excluded }).select('id').single();
      return { id: data!.id, newVersion: true };
    }
    await db.from('br_minutes').update({ body: String(b.body), title: b.title ?? m.title }).eq('id', m.id);
    return { id: m.id };
  },
  async minutes_add(s, b) {
    need(s.can.secretary);
    const { data } = await getSupabaseAdmin().from('br_minutes').insert({ org_id: s.org.id, meeting_date: b.meeting_date, title: b.title, body: b.body, status: b.approved ? 'approved' : 'draft', approved_at: b.approved ? new Date().toISOString() : null, ai_excluded: keepOut(b) }).select('id').single();
    await audit(s, 'minutes_added', data!.id);
    return data;
  },
  /**
   * Past minutes from a file (the guided upload): saved as approved minutes for their meeting date, so they're on
   * the Meetings page and Ask the Club and the connector search them under the same rules as any approved minutes
   * (executive-session passages and individual votes never reach an AI). The same file twice is saved once.
   */
  async minutes_archive(s, b) {
    need(s.can.secretary || s.can.gm, 'Only the GM, the president, the secretary or a Boardroom administrator can upload past minutes.');
    const db = getSupabaseAdmin();
    const date = String(b.meeting_date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error('Enter the date of the meeting.');
    if (date > new Date().toISOString().slice(0, 10)) throw new Error('That meeting date is in the future. Past minutes need the date the meeting was held.');
    const text = String(b.text ?? '').trim();
    if (text.length < 200) throw new Error('That file has almost no text in it. Check it’s the full minutes.');
    const file = String(b.source_file ?? '').slice(0, 200) || null;
    const { data: same } = await db.from('br_minutes').select('id, body').eq('org_id', s.org.id).eq('meeting_date', date).eq('status', 'approved');
    if ((same ?? []).some((m) => m.body.trim() === text)) return { duplicate: true };
    const title = `Board minutes, ${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' })}`;
    const { data, error } = await db.from('br_minutes').insert({ org_id: s.org.id, meeting_date: date, title, body: text, status: 'approved', approved_at: new Date().toISOString(), source_file: file, uploaded_by: s.person.id || null, ai_excluded: keepOut(b) }).select('id').single();
    if (error || !data) throw new Error('Couldn’t save those minutes. Please try again.');
    await audit(s, 'minutes_archived', data.id, { meeting_date: date, file });
    return { id: data.id };
  },
  async minutes_approve(s, b) {
    need(s.can.secretary);
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_minutes').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    await db.from('br_minutes').update({ status: 'approved', approved_at: new Date().toISOString() }).eq('id', m.id);
    await audit(s, 'minutes_approved', m.id);
    return { ok: true };
  },
  async minutes_extract(s, b) {
    need(s.can.secretary);
    const db = getSupabaseAdmin();
    const { data: m } = await db.from('br_minutes').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    if (m.ai_excluded) throw new Error(KEPT_OUT_MSG);
    // The AI reads the AI-safe minutes (tallies kept, named votes out), so excerpts can't carry a roll call.
    const r = await extractDecisions(aiSafeText(m.body, await rosterNames(s.org.id)), m.meeting_date);
    for (const d of r.decisions) {
      await db.from('br_decisions').insert({ org_id: s.org.id, title: d.title, resolution: d.resolution, rationale: d.rationale, decided_on: m.meeting_date, status: ['adopted', 'defeated', 'withdrawn'].includes(d.status) ? d.status : 'adopted', review_status: 'pending', minutes_id: m.id, source_excerpt: d.source_excerpt, tally: d.tally, amount_cents: d.amount_dollars ? Math.round(d.amount_dollars * 100) : null, tags: d.tags ?? [] });
    }
    return { found: r.decisions.length, dropped: r.dropped };
  },

  /* ---------- decisions & actions ---------- */
  async decision_review(s, b) {
    need(s.can.secretary);
    const db = getSupabaseAdmin();
    if (b.reject) await db.from('br_decisions').delete().eq('id', b.id).eq('org_id', s.org.id).eq('review_status', 'pending');
    else await db.from('br_decisions').update({ review_status: 'approved' }).eq('id', b.id).eq('org_id', s.org.id);
    await audit(s, b.reject ? 'decision_rejected' : 'decision_approved', b.id);
    return { ok: true };
  },
  async decision_status(s, b) {
    need(s.can.secretary);
    const db = getSupabaseAdmin();
    await db.from('br_decisions').update({ status: b.status, superseded_by: b.superseded_by || null }).eq('id', b.id).eq('org_id', s.org.id);
    await audit(s, 'decision_status', b.id, { status: b.status });
    return { ok: true };
  },
  async decision_add(s, b) {
    need(s.can.secretary);
    const { data } = await getSupabaseAdmin().from('br_decisions').insert({ org_id: s.org.id, title: b.title, resolution: b.resolution, rationale: b.rationale || null, decided_on: b.decided_on, status: b.status || 'adopted', ai_excluded: keepOut(b), tags: String(b.tags ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), amount_cents: cents(b.amount) }).select('id').single();
    return data;
  },
  async action_save(s, b) {
    const db = getSupabaseAdmin();
    const row = { title: b.title, owner_id: b.owner_id || null, due_date: b.due_date || null, status: b.status || 'open', notes: b.notes || null, budget_cents: cents(b.budget), spent_cents: cents(b.spent), completed_at: b.status === 'completed' ? new Date().toISOString() : null };
    if (b.id) {
      const { data: a } = await db.from('br_action_items').select('owner_id').eq('id', b.id).eq('org_id', s.org.id).single();
      need(!!a && (s.can.manage || a.owner_id === s.person.id));
      await db.from('br_action_items').update(row).eq('id', b.id);
    } else {
      need(s.can.manage || s.can.vote || s.can.gm);
      await db.from('br_action_items').insert({ org_id: s.org.id, ...row });
    }
    return { ok: true };
  },
  async objective_save(s, b) {
    const db = getSupabaseAdmin();
    const status = ['on_track', 'at_risk', 'off_track', 'done'].includes(b.status) ? b.status : 'on_track';
    const pct = Math.max(0, Math.min(100, Math.round(Number(b.pct) || 0)));
    const row = { title: String(b.title ?? '').slice(0, 200), area: b.area || null, measure: b.measure || null, owner_id: b.owner_id || null, committee: b.committee || null, status, pct: status === 'done' ? 100 : pct, target_date: b.target_date || null, update_note: b.update_note || null, updated_at: new Date().toISOString() };
    need(!!row.title, 'Give the objective a name.');
    if (b.id) {
      const { data: o } = await db.from('br_objectives').select('owner_id').eq('id', b.id).eq('org_id', s.org.id).single();
      need(!!o && (s.can.manage || s.can.gm || o.owner_id === s.person.id));
      if (b.remove) { need(s.can.manage); await db.from('br_objectives').delete().eq('id', b.id); return { ok: true }; }
      await db.from('br_objectives').update(row).eq('id', b.id);
    } else {
      need(s.can.manage || s.can.gm, 'The president, secretary or GM sets the board’s objectives.');
      await db.from('br_objectives').insert({ org_id: s.org.id, ...row });
    }
    return { ok: true };
  },
  async calendar_link(s, b) {
    need(!!s.realPerson?.id, 'Sign in as yourself to get a calendar link.');
    const db = getSupabaseAdmin();
    const { data: p } = await db.from('br_people').select('cal_token').eq('id', s.realPerson!.id).single();
    let token = p?.cal_token as string | null;
    if (!token || b?.reset) { token = crypto.randomUUID().replace(/-/g, ''); await db.from('br_people').update({ cal_token: token }).eq('id', s.realPerson!.id); }
    return { token };
  },
  async conflict_disclose(s, b) {
    need(!!s.person.id, 'Disclosures are made by board members.');
    await getSupabaseAdmin().from('br_conflicts').upsert({ org_id: s.org.id, person_id: s.person.id, year: new Date().getFullYear(), disclosure: String(b.disclosure).slice(0, 2000) }, { onConflict: 'org_id,person_id,year' });
    await audit(s, 'conflict_disclosed');
    return { ok: true };
  },

  /* ---------- governing documents ---------- */
  async doc_upload(s, b) {
    need(s.can.secretary || s.can.gm);
    const db = getSupabaseAdmin();
    const text = String(b.text ?? '');
    if (text.length < 200) throw new Error('Paste the full document text.');
    const secs = parseSections(text);
    if (secs.length < 3) throw new Error('Couldn’t find section headings in that text. Check that headings are on their own lines.');
    let docId = b.document_id;
    // A new version only of this club's own document; a new document only of a governing kind.
    if (docId) {
      const { data: own } = await db.from('br_documents').select('id').eq('id', docId).eq('org_id', s.org.id).maybeSingle();
      if (!own) throw new Error('That document isn’t on this board.');
      // Ticking "Keep out of AI" on a new version keeps the whole document out (it never turns it back on).
      if (keepOut(b)) await db.from('br_documents').update({ ai_excluded: true }).eq('id', docId).eq('org_id', s.org.id);
    } else if (b.kind && !['bylaws', 'articles', 'policy', 'rules'].includes(b.kind)) throw new Error('Unknown kind of document.');
    if (!docId) {
      // Lower wins (boardroom_001.sql): articles 10, bylaws 20, policy 40, rules 50.
      const { data } = await db.from('br_documents').insert({ org_id: s.org.id, kind: b.kind || 'bylaws', title: b.title || 'Bylaws', ai_excluded: keepOut(b), precedence: b.kind === 'articles' ? 10 : b.kind === 'policy' ? 40 : b.kind === 'rules' ? 50 : 20 }).select('id').single();
      docId = data!.id;
    }
    const eff = b.effective_from || new Date().toISOString().slice(0, 10);
    // The previous version stops the day before the new one takes effect; history stays queryable.
    const prevEnd = new Date(new Date(eff).getTime() - 86400000).toISOString().slice(0, 10);
    await db.from('br_doc_versions').update({ effective_to: prevEnd }).eq('document_id', docId).is('effective_to', null);
    const { data: ver } = await db.from('br_doc_versions').insert({ org_id: s.org.id, document_id: docId, version_label: b.version_label || `Version of ${eff}`, adopted_date: b.adopted_date || null, effective_from: eff, status: 'verified', source_text: text, uploaded_by: s.person.id || null, source_file: String(b.source_file ?? '').slice(0, 200) || null }).select('id').single();
    for (let i = 0; i < secs.length; i += 50) await db.from('br_sections').insert(secs.slice(i, i + 50).map((x) => ({ org_id: s.org.id, document_id: docId, version_id: ver!.id, ref: x.ref, heading: x.heading, body: x.body, ord: x.ord })));
    await audit(s, 'document_uploaded', ver!.id, { sections: secs.length });
    return { sections: secs.length, version_id: ver!.id };
  },
  async rules_extract(s, b) {
    need(s.can.secretary || s.can.gm);
    const db = getSupabaseAdmin();
    const { data: ver } = await db.from('br_doc_versions').select('id, br_documents!inner(ai_excluded)').eq('id', b.version_id).eq('org_id', s.org.id).maybeSingle();
    if (!ver) throw new Error('Not available.');
    if ((ver as any).br_documents?.ai_excluded) throw new Error(KEPT_OUT_MSG);
    const { data: secs } = await db.from('br_sections').select('ref, body').eq('version_id', b.version_id).eq('org_id', s.org.id).order('ord');
    const r = await extractRules(secs ?? []);
    for (const x of r.rules) await db.from('br_rules').upsert({ org_id: s.org.id, key: x.key, label: x.label, route: x.route, params: x.params ?? {}, section_ref: x.section_ref, quote: x.quote, status: 'extracted' }, { onConflict: 'org_id,key' });
    return { found: r.rules.length, dropped: r.dropped };
  },
  async rule_verify(s, b) {
    need(s.can.secretary);
    await getSupabaseAdmin().from('br_rules').update({ status: 'verified', verified_by: s.person.id || null }).eq('id', b.id).eq('org_id', s.org.id);
    await audit(s, 'rule_verified', b.id);
    return { ok: true };
  },

  /* ---------- finance & capital ---------- */
  async fin_import(s, b) {
    need(s.can.treasurer || s.can.manage || s.can.gm);
    const db = getSupabaseAdmin();
    const parsed = importFinancials(String(b.csv ?? ''), b.statement || 'auto');
    if (!parsed.lines.length) throw new Error('No account lines found. The file needs an account column and an amount column.');
    // The balance sheet box (statement auto, expect bs): a file with no balance sheet in it is refused rather than filed
    // as one or laid over the month's income statement. A combined file found there replaces both, and asks first.
    if (b.expect === 'bs' && !parsed.lines.some((l) => l.statement === 'bs')) throw new Error('Boardroom found no balance sheet in that file (no Assets or Liabilities section). Check that it’s the balance sheet.');
    const report = parsed.report;
    const source = String(b.source_note || 'Pasted figures').slice(0, 200);
    // The same period imported again is a revision: it replaces the figures, records what changed, and the
    // brief goes back to draft so the treasurer approves the new numbers. Nothing is replaced without asking.
    const { data: dups } = await db.from('br_fin_periods').select('id, label, revision, status, created_at').eq('org_id', s.org.id).eq('period_start', b.period_start).eq('period_end', b.period_end).order('created_at', { ascending: false }).limit(1);
    const dup = dups?.[0];
    const statements = { pl: parsed.lines.filter((l) => l.statement === 'pl').length, bs: parsed.lines.filter((l) => l.statement === 'bs').length };
    // keep_other (the guided upload): only the statements in this file are replaced; the month's others stay. So a
    // balance sheet uploaded on its own joins that month's income statement instead of wiping it. Replacing figures
    // already there, or changing an approved month, is still a revision and still asks first.
    if (dup && b.keep_other) {
      const has = (['pl', 'bs'] as const).filter((st) => statements[st] > 0);
      const { data: old } = await db.from('br_fin_lines').select('account, statement, category, mapping_approved, actual_cents, budget_cents, prior_cents').eq('period_id', dup.id);
      const replaced = (old ?? []).filter((l) => (has as readonly string[]).includes(l.statement));
      const isRevision = replaced.length > 0 || dup.status === 'approved';
      if (isRevision && !b.revise) return { duplicate: { id: dup.id, label: dup.label, revision: dup.revision ?? 1, status: dup.status, imported_at: dup.created_at, replaces: replaced.length > 0 } };
      const { changed, added, removed, key } = revisionDiff(replaced, parsed.lines);
      const before = new Map(replaced.map((l) => [key(l), l]));
      const { data: per } = await db.from('br_fin_periods').select('import_report, source_file, source_note').eq('id', dup.id).single();
      const merged = mergeStatementReports(per?.import_report, per?.source_file || per?.source_note || null, report, [...has], source);
      for (const st of has) await db.from('br_fin_lines').delete().eq('period_id', dup.id).eq('org_id', s.org.id).eq('statement', st);
      await db.from('br_fin_lines').insert(parsed.lines.map((l) => {
        const o = before.get(key(l));
        return { org_id: s.org.id, period_id: dup.id, ...l, category: o?.mapping_approved ? o.category : l.category, mapping_approved: !!o?.mapping_approved };
      }));
      const revision = (dup.revision ?? 1) + (isRevision ? 1 : 0);
      const label = merged.sourceLabel ?? source;
      await db.from('br_fin_periods').update({
        source_note: label, source_file: label, revision,
        ...(isRevision ? { status: 'draft', revised_at: new Date().toISOString() } : {}),
        import_report: isRevision ? { ...merged.report, revision: { number: revision, changed, added, removed, previous_status: dup.status } } : merged.report,
      }).eq('id', dup.id);
      if (isRevision) await db.from('br_briefs').update({ status: 'draft', approved_by: null, approved_at: null }).eq('period_id', dup.id).eq('org_id', s.org.id);
      await audit(s, isRevision ? 'financials_revised' : 'financials_added', dup.id, { revision, statements: has, lines: parsed.lines.length, changed: changed.length, added: added.length, removed: removed.length, previous_status: dup.status, file: source });
      return { period_id: dup.id, revised: isRevision, revision, lines: parsed.lines.length, skipped: parsed.skipped, untied: report.untied, flagged: report.flagged.length, statements };
    }
    if (dup && !b.revise) return { duplicate: { id: dup.id, label: dup.label, revision: dup.revision ?? 1, status: dup.status, imported_at: dup.created_at } };
    if (dup) {
      const { data: old } = await db.from('br_fin_lines').select('account, statement, category, mapping_approved, actual_cents, budget_cents, prior_cents').eq('period_id', dup.id);
      const { changed, added, removed, key } = revisionDiff(old ?? [], parsed.lines);
      const before = new Map((old ?? []).map((l) => [key(l), l]));
      const revision = (dup.revision ?? 1) + 1;
      await db.from('br_fin_lines').delete().eq('period_id', dup.id).eq('org_id', s.org.id);
      await db.from('br_fin_lines').insert(parsed.lines.map((l) => {
        const o = before.get(key(l));
        return { org_id: s.org.id, period_id: dup.id, ...l, category: o?.mapping_approved ? o.category : l.category, mapping_approved: !!o?.mapping_approved };
      }));
      await db.from('br_fin_periods').update({ label: b.label || dup.label, source_note: source, source_file: source, revision, status: 'draft', revised_at: new Date().toISOString(), import_report: { ...report, revision: { number: revision, changed, added, removed, previous_status: dup.status } } }).eq('id', dup.id);
      await db.from('br_briefs').update({ status: 'draft', approved_by: null, approved_at: null }).eq('period_id', dup.id).eq('org_id', s.org.id);
      await audit(s, 'financials_revised', dup.id, { revision, lines: parsed.lines.length, changed: changed.length, added: added.length, removed: removed.length, previous_status: dup.status });
      return { period_id: dup.id, revised: true, revision, lines: parsed.lines.length, skipped: parsed.skipped, untied: report.untied, changed: changed.length, flagged: report.flagged.length, statements };
    }
    const { data: per } = await db.from('br_fin_periods').insert({ org_id: s.org.id, label: b.label, period_start: b.period_start, period_end: b.period_end, source_note: source, source_file: source, import_report: report }).select('id').single();
    await db.from('br_fin_lines').insert(parsed.lines.map((l) => ({ org_id: s.org.id, period_id: per!.id, ...l, mapping_approved: false })));
    await audit(s, 'financials_imported', per!.id, { lines: parsed.lines.length, untied: report.untied, flagged: report.flagged.length });
    return { period_id: per!.id, lines: parsed.lines.length, skipped: parsed.skipped, untied: report.untied, flagged: report.flagged.length, statements };
  },
  async fin_map(s, b) {
    need(s.can.treasurer || s.can.manage);
    // Confirmation required; an approved brief goes back to draft and is rebuilt (brief.ts remapLines).
    const r = await remapLines(s.org.id, s.person.name || s.email, ((b.mappings ?? []) as { id: string; category: string | null }[]).slice(0, 500), b.confirmed === true);
    if (r.changes.length) await audit(s, 'fin_mapping_changed', undefined, { changes: r.changes, briefs_reopened: r.reopened });
    return { ok: true, ...r };
  },
  async brief_build(s, b) { need(s.can.treasurer || s.can.manage || s.can.gm); return { id: await buildBrief(s.org.id, b.period_id) }; },
  async brief_stage(s, b) {
    const db = getSupabaseAdmin();
    const { data: br } = await db.from('br_briefs').select('*').eq('id', b.id).eq('org_id', s.org.id).single();
    if (b.stage === 'management_review') { need(s.can.treasurer || s.can.manage); await db.from('br_briefs').update({ status: 'management_review' }).eq('id', br.id); }
    if (b.stage === 'gm_note') { need(s.can.gm); await db.from('br_briefs').update({ gm_note: String(b.note ?? '').slice(0, 3000) }).eq('id', br.id); }
    if (b.stage === 'approved') {
      need(s.can.treasurer || s.can.owner, 'The treasurer approves the brief.');
      await db.from('br_briefs').update({ status: 'approved', approved_by: s.person.id || null, approved_at: new Date().toISOString() }).eq('id', br.id);
      await db.from('br_fin_periods').update({ status: 'approved' }).eq('id', br.period_id);
    }
    await audit(s, `brief_${b.stage}`, br.id);
    return { ok: true };
  },
  async component_save(s, b) {
    need(s.can.treasurer || s.can.gm || s.can.manage);
    const db = getSupabaseAdmin();
    const row = { name: b.name, category: b.category || 'facility', install_year: Number(b.install_year), useful_life: Number(b.useful_life), remaining_life_override: b.remaining_life_override === '' || b.remaining_life_override == null ? null : Number(b.remaining_life_override), cost_cents: cents(b.cost) ?? 0, condition: b.condition || 'fair', notes: b.notes || null, cost_source: b.cost_source || null, cost_year: new Date().getFullYear() };
    if (b.delete && b.id) await db.from('br_components').delete().eq('id', b.id).eq('org_id', s.org.id);
    else if (b.id) await db.from('br_components').update(row).eq('id', b.id).eq('org_id', s.org.id);
    else await db.from('br_components').insert({ org_id: s.org.id, ...row });
    return { ok: true };
  },
  async reserve_settings(s, b) {
    need(s.can.treasurer || s.can.manage);
    await getSupabaseAdmin().from('br_reserve_settings').upsert({ org_id: s.org.id, reserve_cents: cents(b.reserve) ?? 0, committed_cents: cents(b.committed) ?? 0, annual_contribution_cents: cents(b.contribution) ?? 0, floor_cents: cents(b.floor) ?? 0, inflation_pct: Number(b.inflation_pct ?? 3), interest_pct: Number(b.interest_pct ?? 1), member_units: Number(b.member_units ?? 0), as_of: new Date().toISOString().slice(0, 10) });
    return { ok: true };
  },
  /**
   * A reference document (the reserve study): its text, kept for search. The newest is the one Ask the Club reads
   * (for people allowed to see financials); an earlier one is marked replaced, not deleted. Nothing else is
   * filled in from it: the capital plan's components are entered on the Capital page.
   */
  async reference_upload(s, b) {
    need(s.can.treasurer || s.can.manage || s.can.gm, 'Only the GM, the treasurer, the president, the secretary or a Boardroom administrator can upload the reserve study.');
    const kind: unknown = b.kind;
    if (!isReferenceKind(kind)) throw new Error('Unknown kind of document.');
    const text = String(b.text ?? '').trim();
    if (text.length < 500) throw new Error('That file has almost no text in it. Check it’s the full report, not a cover page or a scan.');
    const db = getSupabaseAdmin();
    const file = String(b.source_file ?? '').slice(0, 200) || null;
    const title = (String(b.title ?? '').trim() || file || REFERENCE_KINDS[kind]).slice(0, 160);
    const { data, error } = await db.from('br_reference_docs').insert({ org_id: s.org.id, kind, title, source_file: file, source_text: text, uploaded_by: s.person.id || null, ai_excluded: keepOut(b) }).select('id').single();
    if (error || !data) throw new Error('Couldn’t save that file. Please try again.');
    await db.from('br_reference_docs').update({ replaced_at: new Date().toISOString() }).eq('org_id', s.org.id).eq('kind', kind).is('replaced_at', null).neq('id', data.id);
    await audit(s, 'reference_uploaded', data.id, { kind, file, chars: text.length });
    return { id: data.id };
  },
  async scenario(s, b) {
    need(s.can.finance);
    const cap = await capitalSnapshot(s.org.id);
    const st = cap.settings;
    const f = fundingScenario({ reserve_cents: st?.reserve_cents ?? 0, committed_cents: st?.committed_cents ?? 0, quote_cents: cents(b.quote) ?? 0, floor_cents: st?.floor_cents ?? 0, units: st?.member_units ?? 0, months: Number(b.months || 12) });
    // The same projection as the page, with this quote in it (linked to a component, it replaces that estimate: counted once).
    const q = cents(b.quote) ?? 0;
    const componentId = b.component_id && cap.components.some((c: any) => c.id === b.component_id) ? String(b.component_id) : null;
    // When the contractor is paid ("2028-03"): the whole payment lands in that month and year. Blank = not known.
    const pm = /^(\d{4})-(\d{2})$/.exec(String(b.pay_month ?? '').trim());
    const pay = pm ? { year: Number(pm[1]), month: Number(pm[2]) } : null;
    if (b.pay_month && !pm) throw new Error('The payment date isn’t a valid month. Use a month and year, like March 2027.');
    const plan = st && q > 0 ? reservePlan(cap.components as any, st, cap.planYear, { quote: { cents: q, componentId, name: String(b.name ?? '').slice(0, 120) || undefined, pay } }) : null;
    return { ...f, plan, pay };
  },

  /* ---------- AI drafting ---------- */
  async gen_member_comm(s, b) {
    need(s.can.gm || s.can.manage);
    const { data: d } = await getSupabaseAdmin().from('br_decisions').select('*').eq('id', b.decision_id).eq('org_id', s.org.id).single();
    if (d.restricted) throw new Error('Executive-session decisions are not written up for members.');
    if (d.ai_excluded) throw new Error(KEPT_OUT_MSG);
    const names = await rosterNames(s.org.id);
    return memberCommunication({ org: s.org.name, decision: d.title, resolution: aiSafeText(d.resolution, names), rationale: d.rationale ? aiSafeText(d.rationale, names) : d.rationale, amount: d.amount_cents ? `$${(d.amount_cents / 100).toLocaleString('en-US')}` : null, facts: String(b.facts ?? ''), audience: b.audience || 'All members' });
  },
  async gen_onboarding(s, b) {
    const db = getSupabaseAdmin();
    const target = b.person_id || s.person.id;
    need(target === s.person.id || s.can.manage);
    const [{ data: p }, { data: roles }, { data: rules }, { data: decs }, { data: acts }, { data: brief }, { data: mtgs }] = await Promise.all([
      db.from('br_people').select('name').eq('id', target).single(),
      db.from('br_roles').select('role, committee').eq('person_id', target),
      db.from('br_rules').select('label, section_ref, quote').eq('org_id', s.org.id).eq('status', 'verified'),
      db.from('br_decisions').select('title, decided_on, status, resolution').eq('org_id', s.org.id).eq('review_status', 'approved').eq('restricted', false).eq('ai_excluded', false).in('status', ['adopted', 'amended']).order('decided_on', { ascending: false }).limit(25),
      db.from('br_action_items').select('title, due_date, status').eq('org_id', s.org.id).neq('status', 'completed'),
      db.from('br_briefs').select('insights').eq('org_id', s.org.id).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      db.from('br_meetings').select('title, starts_at').eq('org_id', s.org.id).gte('starts_at', new Date().toISOString()).order('starts_at').limit(4),
    ]);
    return onboardingBrief({
      org: s.org.name, name: p!.name, role: (roles ?? []).map((r) => (ROLE_LABEL[r.role] ?? r.role) + (r.committee ? ` (${r.committee})` : '')).join(', '),
      governance: (rules ?? []).map((r) => `${r.label}: "${r.quote}" (${r.section_ref})`).join('\n'),
      decisions: aiSafeText((decs ?? []).map((d) => `${d.decided_on} ${d.title}: ${d.resolution}`).join('\n'), await rosterNames(s.org.id)),
      actions: (acts ?? []).map((a) => `${a.title} (due ${a.due_date ?? 'n/a'}, ${a.status})`).join('\n'),
      finance: s.can.finance ? ((brief?.insights as any[]) ?? []).map((i) => i.finding).join('\n') : '(not shared with this role)',
      calendar: (mtgs ?? []).map((m) => `${m.title} ${new Date(m.starts_at).toDateString()}`).join('\n'),
    });
  },
  async gen_committee(s, b) { return committeeRecommendation({ org: s.org.name, committee: String(b.committee ?? 'Committee'), notes: aiSafeText(String(b.notes ?? ''), await rosterNames(s.org.id)) }); },

  /* ---------- people ---------- */
  async person_save(s, b) {
    need(s.can.manage);
    const db = getSupabaseAdmin();
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email.');
    if (isSharedDemoEmail(email)) throw new Error('That’s the sample club’s shared demo login. Use the person’s own email.');
    const { data: p } = await db.from('br_people').upsert({ org_id: s.org.id, email, name: String(b.name).trim() }, { onConflict: 'org_id,email' }).select('id').single();
    if (b.role) await db.from('br_roles').insert({ org_id: s.org.id, person_id: p!.id, role: b.role, voting: ['president', 'vice_president', 'secretary', 'treasurer', 'director'].includes(b.role), committee: b.committee || null, term_start: b.term_start || new Date().toISOString().slice(0, 10), term_end: b.term_end || null });
    await audit(s, 'person_saved', p!.id, { role: b.role });
    // Everyone added gets one invitation email (sign in + connect your AI), unless the manager unticked it.
    const invite = b.invite !== false && !s.org.is_demo && email !== s.email ? await sendInvite(s, p!.id) : null;
    return { id: p!.id, invited: invite?.sent ?? false, invite_error: invite && !invite.sent ? invite.error : undefined };
  },
  /* ---------- AI boundary: the club's connector setting, and the home-page connect card ---------- */
  async ai_connector_set(s, b) {
    need(s.can.manage, 'Only the president, secretary or an administrator can change this.');
    if (s.org.is_demo) throw new Error('This setting can’t be changed on the sample club.');
    const mode = String(b.mode ?? '');
    if (!['boardroom_only', 'governance', 'governance_finance'].includes(mode)) throw new Error('Pick one of the three options.');
    const { data: o } = await getSupabaseAdmin().from('br_orgs').select('settings').eq('id', s.org.id).single();
    await getSupabaseAdmin().from('br_orgs').update({ settings: { ...((o?.settings as any) ?? {}), ai_connector: mode } }).eq('id', s.org.id);
    await audit(s, 'ai_connector_set', s.org.id, { mode });
    return { ok: true, mode };
  },
  async connect_card_dismiss(s) {
    // Sample-club visitors share one login, so their dismissal lives in their own browser instead.
    if (s.realPerson && !s.org.is_demo) await getSupabaseAdmin().from('br_people').update({ connect_card_dismissed_at: new Date().toISOString() }).eq('id', s.realPerson.id);
    return { ok: true };
  },
  async my_connection(s) {
    if (!s.realPerson) return { connected_at: null, client: null };
    const { data } = await getSupabaseAdmin().from('br_people').select('mcp_connected_at, mcp_client').eq('id', s.realPerson.id).maybeSingle();
    return { connected_at: data?.mcp_connected_at ?? null, client: data?.mcp_client ?? null };
  },
  async person_invite(s, b) {
    need(s.can.manage);
    const r = await sendInvite(s, String(b.id ?? ''));
    if (!r.sent) throw new Error(r.error ?? 'The invitation didn’t go out.');
    return { ok: true };
  },
  async role_end(s, b) {
    need(s.can.manage);
    const end = b.term_end || new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const db = getSupabaseAdmin();
    const { data: role } = await db.from('br_roles').update({ term_end: end }).eq('id', b.id).eq('org_id', s.org.id).select('person_id').maybeSingle();
    let signedOut = false;
    // A term ended today or earlier that leaves the person with no current role here: end their sign-ins now.
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    if (role?.person_id && end <= today) {
      const { data: left } = await db.from('br_roles').select('term_start, term_end').eq('person_id', role.person_id).eq('org_id', s.org.id);
      if (!(left ?? []).some((r: any) => r.term_start <= today && (!r.term_end || r.term_end >= today))) {
        const { data: p } = await db.from('br_people').select('email').eq('id', role.person_id).maybeSingle();
        if (p?.email) { await endSignins(db, p.email, new Date().toISOString()); signedOut = true; }
      }
    }
    await audit(s, 'role_ended', b.id, { term_end: end, signins_ended: signedOut });
    return { ok: true };
  },
};

export async function POST(req: Request) {
  let b: any;
  try { b = await req.json(); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }); }
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in with the email your board secretary added.' }, { status: 401 });
  const fn = OPS[b?.op];
  if (!fn) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  if (s.org.is_demo && DEMO_LOCKED.has(b.op) && !isPlatformOwnerEmail(s.email)) {
    return NextResponse.json({ error: 'That’s switched off on the demo board so it stays the same for everyone. On your own club’s Boardroom it works.' }, { status: 403 });
  }
  // Demo visitors share one login: anything that would change the board for the next visitor is not saved.
  if (s.org.is_demo && !DEMO_VISITOR_OPS.has(b.op) && !isPlatformOwnerEmail(s.email)) {
    return NextResponse.json({ error: demoNotSavedMessage(b.op, b), demo: true }, { status: 409 });
  }
  // Round 10: "Act as" is one cookie shared by every tab. A page rendered for one persona must not act as
  // another that a different tab switched to: refuse, so the page reloads (who confirms is always the session).
  if (s.org.is_demo && typeof b._as === 'string' && b.op !== 'act_as' && b.op !== 'switch_org') {
    const now = s.actingAs ? s.person.id : '';
    if (b._as !== now) return NextResponse.json({ error: `You’re now acting as ${s.actingAs ? s.person.name : 'yourself (administrator)'} (changed in another tab). Reload this page before continuing.`, persona_changed: true }, { status: 409 });
  }
  try {
    return NextResponse.json((await fn(s, b)) ?? { ok: true });
  } catch (e: any) {
    const status = e instanceof Denied ? 403 : 400;
    if (!(e instanceof Denied)) console.error('[boardroom]', b.op, e?.message ?? e);
    return NextResponse.json({ error: e?.message ?? 'Something went wrong.' }, { status });
  }
}
