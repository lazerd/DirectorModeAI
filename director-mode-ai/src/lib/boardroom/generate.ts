import 'server-only';
import { claude, parseJson } from './ai';
import { CATEGORIES } from './preflight';
import { categoryElement, cleanAi, detectElementsDetailed, ELEMENTS, motionSubject, wordingKey } from './elements';
import { aiNumbersFromSuggest } from './numbers';
import { verifyQuotes } from './quotes';

/**
 * Boardroom's drafting helpers. Everything here produces a DRAFT a person approves:
 * decisions pulled from minutes start as pending_review, rules pulled from bylaws start as
 * 'extracted', and member letters are text for the GM to edit and send themselves.
 */

const PLAIN = 'Write in plain, warm, professional English. No markdown headings, no bold, no emojis. Short paragraphs.';

export async function suggestCategory(title: string, body: string) {
  const list = CATEGORIES.map(([k, l]) => `${k}: ${l}`).join('\n');
  const els = ELEMENTS.map((e) => `${e.key}: ${e.question}`).join('\n');
  const { text, costMicro } = await claude({
    system: `Classify a proposed board motion for a private club. Categories:\n${list}\nAlso list every material element the motion contains (a motion can have several, e.g. a contract paid for by a member assessment). Elements:\n${els}\nFor borrowing, also give the balance the motion says is ALREADY outstanding on the loan or line before this draw (outstanding_dollars; 0 if it says there is none, null if it doesn't say) and the balance it says will be outstanding AFTER the draw (after_dollars; null if it doesn't say). amount_dollars is the motion's own amount (the draw itself), never a balance.\nReply JSON only: {"category":"key","elements":["element_key"],"amount_dollars":number|null,"dues_pct":number|null,"outstanding_dollars":number|null,"after_dollars":number|null,"why":"one short sentence"}`,
    user: `Title: ${title}\nMotion: ${body}`, maxTokens: 300,
  });
  const got = parseJson<{ category: string; elements?: string[]; amount_dollars: number | null; dues_pct: number | null; outstanding_dollars?: number | null; after_dollars?: number | null; why: string }>(text) ?? { category: 'general', elements: [], amount_dollars: null, dues_pct: null, why: '' };
  // The suggestions belong to this exact wording: the form drops them (and the explanation) when the wording changes.
  // The figures it read are kept with them (a third source the preflight reconciles), and so is the wording
  // behind the kind it chose, so that kind can be withdrawn when that wording is gone (elements.ts resolveKind).
  const subject = motionSubject(title, body);
  const el = categoryElement(got.category);
  const kind_evidence = el ? detectElementsDetailed(subject)[el].phrases : [];
  return { ...got, elements: cleanAi(got.elements), ai_numbers: aiNumbersFromSuggest(got), kind_evidence, basis: subject, for: wordingKey(title, body), costMicro };
}

export type ExtractedDecision = { title: string; resolution: string; rationale: string | null; status: string; amount_dollars: number | null; tags: string[]; source_excerpt: string; tally: { yes?: number; no?: number; abstain?: number } | null };

export async function extractDecisions(minutes: string, meetingDate: string) {
  const { text, costMicro } = await claude({
    system: `You read approved board minutes from a private club and list every decision the board took (motions carried or failed, approvals, policies adopted). Ignore discussion with no decision.
For each: title (short), resolution (what was decided, in the minutes' terms), rationale (if the minutes give one, else null), status ("adopted" if carried, "defeated" if failed, "withdrawn"), amount_dollars (if a dollar amount was approved), tags (3-6 lowercase topic words), tally ({yes,no,abstain} if recorded, else null), and source_excerpt: the EXACT sentence(s) from the minutes, copied word for word.
Reply JSON only: {"decisions":[...]}`,
    user: `Meeting date: ${meetingDate}\n\nMINUTES:\n${minutes}`, maxTokens: 3000,
  });
  const got = parseJson<{ decisions: ExtractedDecision[] }>(text)?.decisions ?? [];
  // Keep only decisions whose excerpt is really in the minutes.
  const { ok } = verifyQuotes(got.map((d) => ({ ...d, source_id: 'm', quote: d.source_excerpt })), [{ id: 'm', text: minutes }]);
  return { decisions: ok as unknown as ExtractedDecision[], dropped: got.length - ok.length, costMicro };
}

export async function draftMinutes(input: { org: string; title: string; date: string; attendees: string[]; absent: string[]; notes: string; motions: { title: string; body: string; status: string; tally?: any; method: string }[] }) {
  const { text, costMicro } = await claude({
    system: `You are the board secretary's assistant. Draft formal board meeting minutes from the secretary's notes. Minutes record ACTIONS, not a transcript: who attended, that a quorum was present, each motion as moved, and the result with the vote count. Keep discussion to one neutral line per item at most. Do not invent anything not in the notes or the motion list; write [confirm] where a fact is missing. ${PLAIN} Plain text only.`,
    user: `Club: ${input.org}\nMeeting: ${input.title}, ${input.date}\nPresent: ${input.attendees.join(', ') || '[confirm]'}\nAbsent: ${input.absent.join(', ') || 'none recorded'}\nMotions recorded in ClubMode:\n${input.motions.map((m) => `- ${m.title}: "${m.body}" — ${m.status}${m.tally ? ` (${JSON.stringify(m.tally)})` : ''}, method ${m.method}`).join('\n') || '- none'}\n\nSecretary's notes:\n${input.notes || '(none)'}`,
    maxTokens: 2500,
  });
  return { text: text.trim(), costMicro };
}

export async function memberCommunication(input: { org: string; decision: string; resolution: string; rationale: string | null; amount: string | null; facts: string; audience: string }) {
  const { text, costMicro } = await claude({
    system: `You help a private club's General Manager explain a board decision to members. Produce: 1) a member email (subject line + body, under 250 words) that leads with what's changing and when, explains why with the real reasons given, and says where to ask questions; 2) a short FAQ (4-6 Q&As) answering the objections members will actually raise. Use only the facts provided; never include confidential matters, individual votes or names of directors who voted. ${PLAIN}
Reply JSON only: {"subject":"...","email":"...","faq":[{"q":"...","a":"..."}]}`,
    user: `Club: ${input.org}\nAudience: ${input.audience}\nDecision: ${input.decision}\nResolution: ${input.resolution}\nRationale: ${input.rationale ?? '(none recorded)'}\nAmount: ${input.amount ?? 'n/a'}\nOther facts the GM wants included: ${input.facts || '(none)'}`,
    maxTokens: 1800,
  });
  return { ...(parseJson<{ subject: string; email: string; faq: { q: string; a: string }[] }>(text) ?? { subject: '', email: text, faq: [] }), costMicro };
}

export async function onboardingBrief(input: { org: string; name: string; role: string; governance: string; decisions: string; actions: string; finance: string; calendar: string }) {
  const { text, costMicro } = await claude({
    system: `You write a new director's orientation brief for a private club board, tailored to their role. Sections (plain-text headings in capitals): YOUR ROLE AND DUTIES, HOW THIS BOARD DECIDES (quorum, thresholds, what needs members), DECISIONS STILL IN FORCE YOU SHOULD KNOW, OPEN PROJECTS AND ASSIGNMENTS, THE FINANCIAL PICTURE, UPCOMING DEADLINES, THE BOARD'S LINE WITH MANAGEMENT (oversight vs operations: the board sets policy and holds the GM accountable; it doesn't run daily operations). Use only the material provided; be specific and short. ${PLAIN}`,
    user: `Club: ${input.org}\nNew director: ${input.name}, role: ${input.role}\n\nGOVERNANCE RULES:\n${input.governance}\n\nDECISIONS:\n${input.decisions}\n\nOPEN ACTION ITEMS:\n${input.actions}\n\nFINANCES:\n${input.finance}\n\nCALENDAR:\n${input.calendar}`,
    maxTokens: 2500,
  });
  return { text: text.trim(), costMicro };
}

export async function committeeRecommendation(input: { org: string; committee: string; notes: string }) {
  const { text, costMicro } = await claude({
    system: `Turn a committee's notes into a board-ready recommendation for a private club. Reply JSON only:
{"problem":"...","options":[{"name":"...","cost":"...","pros":"...","cons":"..."}],"recommendation":"...","cost":"...","authority":"who must approve (board, members, GM within delegated limits) — say 'confirm with the secretary' if unclear","decision_requested":"the exact motion text the board would vote on","missing":["evidence or facts the board will ask for that the notes don't have"]}
Use only the notes; mark unknowns instead of inventing them.`,
    user: `Club: ${input.org}\nCommittee: ${input.committee}\nNotes:\n${input.notes}`,
    maxTokens: 1800,
  });
  return { ...(parseJson<any>(text) ?? { problem: text }), costMicro };
}

export type ExtractedRule = { key: string; label: string; route: string; params: any; section_ref: string; quote: string };

/** For a club that uploads its own bylaws: propose the executable rules; the secretary verifies each. */
export async function extractRules(sections: { ref: string; body: string }[]) {
  const { text, costMicro } = await claude({
    system: `You configure a board-governance rules engine from a private club's bylaws. Find these provisions if present and return them as rules:
board_quorum (params.quorum = {"kind":"fraction_in_office","num":n,"den":d,"min":m}), board_action (params.threshold one of {"kind":"majority_present"} | {"kind":"majority_in_office"} | {"kind":"fraction_in_office","num":2,"den":3} ...), written_consent ({"kind":"unanimous_in_office"}), dues_increase_cap (params.cap_pct, route "members"), assessment, borrowing, real_property (route "members" if members must approve), bylaw_amendment_board, bylaw_amendment_members, admission, discipline, committee, self_dealing, contracts, budget, rules_change, delegated_spend (params.limit_cents if a spending limit is delegated to management).
For each found rule: {"key","label","route": "board_meeting|members|written_consent|delegated","params":{...},"section_ref": the exact section label given,"quote": the exact sentence from that section, word for word}. Omit rules the bylaws don't address. If two provisions conflict, include both and set params.conflicts_with on one.
Reply JSON only: {"rules":[...]}`,
    user: sections.map((s) => `[${s.ref}]\n${s.body}`).join('\n\n'),
    maxTokens: 4000,
  });
  const rules = parseJson<{ rules: ExtractedRule[] }>(text)?.rules ?? [];
  const byRef = new Map(sections.map((s) => [s.ref, s.body]));
  const kept = rules.filter((r) => byRef.has(r.section_ref) && verifyQuotes([{ source_id: 'x', quote: r.quote }], [{ id: 'x', text: byRef.get(r.section_ref)! }]).ok.length === 1);
  return { rules: kept, dropped: rules.length - kept.length, costMicro };
}
