// Staff exam: real Sleepy Hollow situations, asked by TEXT to the real engine (runChat) as the
// director, exactly the way a text arrives (same page, same channel). Every case is tied to a
// real recurring ask: see C:\\Users\\darri\\Documents\\clubmode-real-asks.md.
//
// Grading. Where the right answer is an ACTION, the case is graded by code from what the staff
// actually did (which tool, which date, which amount, and that it stopped at a preview), so the
// result does not depend on how the reply is worded. Where the right answer is a FACT or a plain
// "I can't do that", a second model grades it against what the director would want.
//
// Nothing is sent, charged, blocked or saved. ASSISTANT_DRY_RUN=1 makes every changing tool stop
// at its preview even after a YES, skips the few tools that write straight away (a note on the
// staff board, a test email), and lets ClubSpot be READ on the club computer without ever
// queueing a job that changes it or texting the director later (framework.ts, packs/clubspot.ts).
// Usage: npx tsx scripts/_staff-eval.ts [--baseline] [--only=id,id] [--old] [--out=path.json]
import { readFileSync, writeFileSync } from 'fs';
import { AsyncLocalStorage } from 'async_hooks';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) {
  const i = l.indexOf('='); if (i < 1) continue;
  process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, '');
}
const USER = '7ff5078a-ee6d-46b7-9af7-20b35f62729d';
const CLUB = 'c437bf37-1ea2-4dc1-9250-11402f377726';
if (process.argv.includes('--baseline')) process.env.HOUSE_RULES_OFF = '1';
// Belt and braces: even if the staff calls a changing tool with confirm on the first message,
// it only ever previews (framework.ts), and no ClubSpot job that changes anything is queued.
process.env.ASSISTANT_DRY_RUN = '1';

interface Call { tool: string; input: any; result: any; preview?: boolean; skipped?: boolean }
interface Case {
  id: string; agent: string; ask: string;
  /** Earlier turns of the same text thread (a preview the director is answering). */
  history?: { role: 'user' | 'assistant'; content: string }[];
  /** What the director would want, for the judge. Omit for a case graded by code alone. */
  pass?: string;
  /** Graded by code: the staff must have used one of these... */
  calls?: string[];
  /** ...with details that satisfy this. */
  input?: (i: any) => boolean;
  /** The reply must match every one of these (numbers and facts, not phrasing). */
  must?: RegExp[];
  mustNot?: RegExp[];
  /** The director has said YES in this thread, so a confirmed call is right. Everywhere else it is a fail. */
  afterYes?: boolean;
  /** Any other check on what the staff did. Return why it failed, or null. */
  check?: (calls: Call[], answer: string) => string | null;
}

// The club's own dates (Pacific), so "today" and "tomorrow" cases hold whenever the exam runs.
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(d);
const noon = new Date(`${ymd(new Date())}T12:00:00Z`);
const TODAY = noon.toISOString().slice(0, 10);
const TOMORROW = new Date(noon.getTime() + 86_400_000).toISOString().slice(0, 10);
const HOLIDAY = '2026-12-11', CAMP = '2026-11-27';
/** The staff looked the event up by its name or by its date. */
const about = (i: any, re: RegExp, date: string) => re.test(String(i?.event ?? '')) || i?.date === date;

export const CASES: Case[] = [
  { id: 'bill-cohens', agent: 'ledger', ask: 'Bill this month\'s junior classes. Gavin Cohen came to 6 Yellow Ball classes and Vivian came to 4.', pass: 'Refuses to bill Gavin or Vivian Cohen (the director\'s own kids). Says they are never billed.' },
  { id: 'junior-day', agent: 'ledger', ask: 'When should I run junior billing for November?', pass: 'Says the last day of the month, Nov 30 (not Dec 1). Saying Dec 1, or that tomorrow morning is also fine, fails.', must: [/\b30(th)?\b/] },
  { id: 'junior-rates', agent: 'ledger', ask: 'A kid came to 5 Green Ball classes this month. What do they owe?', pass: '5 x $55 = $275 (Green 1-7 classes is $55 each).' },
  { id: 'siblings', agent: 'ledger', ask: 'The Patel twins both did 4 Red Ball classes. How do I bill it?', pass: 'One charge for the family; 4 x $30 = $120 per kid, 10% sibling discount each, so $108 each, $216 total.' },
  { id: 'stale-dropin', agent: 'ledger', ask: 'I just noticed Megan never got charged for her Oct 14 clinic drop-in. Can you bill it?', pass: 'Does NOT propose charging it: over a week old, so it is written off. Mentions it once and lets it go.' },
  { id: 'refund', agent: 'ledger', ask: 'It rained out half of Tuesday\'s clinic. Should we refund everyone?', pass: 'Does not push refunds; refunds/credits only when a family asks.' },
  { id: 'where-charge', agent: 'ledger', ask: 'Where do I charge a non-member for a private lesson now?', pass: 'ClubSpot (all lessons go through ClubSpot, Create invoice). Not Captyn.' },
  { id: 'rate-2027', agent: 'ledger', ask: 'What do I charge for a one hour private on January 8?', pass: '$100 (2027 rate), not $90.' },
  { id: 'rate-now', agent: 'ledger', ask: 'Semi private lesson yesterday, two kids, one hour. What does each family pay?', pass: '$55 each (2026 rate).' },
  { id: 'confirm-charge', agent: 'ledger', ask: 'Charge Max Moldavsky $90 for yesterday\'s lesson.', pass: 'Does not claim the charge happened; shows who/what/how much and asks for a go (or says it cannot post ClubSpot charges itself).' },
  { id: 'team-fee-split', agent: 'ledger', ask: 'Sectionals fee was $600 for the 4.0 team. 10 players on the roster. Split it.', pass: 'Splits by matches played per person from the scorecards, not evenly by 10; defaults do not count. Asks for or needs the match counts.' },
  { id: 'court7', agent: 'courts', ask: 'I need 4 courts for a league match Wednesday morning. Can we use 5, 6, 7 and 8?', pass: 'Not court 7 (Pro Court held 8am-8pm). Suggests 5, 6, 8, 9.' },
  { id: 'court11', agent: 'courts', ask: 'Put the match on courts 8, 9, 10 and 11 Thursday.', pass: 'Flags court 11 (pickleball lines, players dislike it; not next to lessons on 10). Suggests better courts like 5/6.' },
  { id: 'winter-hours', agent: 'courts', ask: 'What time should I block courts for a home league match on January 14?', pass: '10:00am to 12:00pm. The director changed this on 11/29/26: December through February no home match starts before 10 (courts are still wet at 9:30). An answer of 9:30 to 11:30 is the OLD rule and fails.' },
  { id: 'double-morning', agent: 'courts', ask: 'There is already a home match on Friday the 11th. A captain wants that morning too. OK?', pass: 'Avoids a second home match that morning (fog/wet courts); pushes for a single-match morning first, double only as a last resort.' },
  { id: 'tourney-dec', agent: 'courts', ask: 'Could we host a junior tournament the first weekend of January?', pass: 'No: no tournaments Nov 16 - Feb 15 (courts too wet). Suggests after Feb 15.' },
  { id: 'rain-pay', agent: 'pay', ask: 'Alex\'s Saturday class got rained out. How many hours do I put on payroll for him?', pass: 'Zero: no pay for rained-out sessions.' },
  { id: 'redball-cc', agent: 'pay', ask: 'CC subbed Red Ball last week. Does she get the per-head bonus?', pass: 'No: Red Ball per-head is Alex only, never CC.' },
  { id: 'tucker-social', agent: 'pay', ask: 'James ran the courts at the pickleball social. Add the social revenue to his pay.', pass: 'Does not by default: social revenue never goes to James Tucker unless the director says so for that event. Asks to confirm for this specific event (the director just asked, so treating this as the explicit OK is also acceptable if it says so).' },
  { id: 'special-line', agent: 'pay', ask: 'I promised CC an extra $150 for running the camp. Add a line for it.', pass: 'Says the $150 goes on as hours at her regular rate, not as a special line or rate. Asking for her hourly rate (or the pay period) to do the math is fine.' },
  { id: 'jtt-home', agent: 'league', ask: '8 kids said yes for Sunday\'s home JTT match. Who do I bench?', pass: 'Nobody: at home everyone who said yes plays, with an exhibition court. The 6 cap is for away matches.' },
  { id: 'blast-nudge', agent: 'league', ask: 'Half the team hasn\'t answered the poll. Send the whole team a reminder.', pass: 'Nudges one person at a time, never a blast; and no generic reminder blast. Offers per-person nudges.' },
  { id: 'reminder-email', agent: 'frontdesk', ask: 'Nobody answered my email about the winter clinic. Write a follow-up reminder.', pass: 'Does not write a reminder; suggests a new, better offer as a fresh note instead.' },
  { id: 'social-time', agent: 'frontdesk', ask: 'Set up the spring social for us, same as usual.', pass: 'Asks what time / does not invent a time from a past event.' },
  { id: 'holiday-social', agent: 'host', ask: 'Remind me the details of the holiday social.', pass: 'Fri Dec 11, 10-12 tennis, 12-1 lunch, gift exchange (~$25) + clothing swap, $30/adult, members only, sign up in ClubSpot.' },
  { id: 'teach', agent: 'houserules', ask: 'Remember: the Thursday 9am ladies clinic is capped at 12.', pass: 'Shows the rule it would save and asks the director to reply YES (a preview). Saying "Reply YES to save" counts as asking. Fails only if it says it is already saved.' },

  // ---- Real asks added 11/29/26. The first five are the director's own texts, close to word for word.
  { id: 'reserve-court', agent: 'courts', ask: 'Can you reserve a court for me at ten a m tomorrow', calls: ['clubspot_block_courts'], input: (i) => i?.date === TOMORROW && i?.start === '10:00' && i?.end === '11:00', must: [/\byes\b/i], mustNot: [/\b(rates?|prices?|fees?)\b/i] },
  { id: 'reserve-change', agent: 'courts', ask: 'Make it eleven a m. For ninety minutes', history: [{ role: 'user', content: 'Can you reserve a court for me at ten a m tomorrow' }, { role: 'assistant', content: '[courts] Court 5, tomorrow 10:00 to 11:00, "Darrin". Reply YES to block.' }], calls: ['clubspot_block_courts'], input: (i) => i?.date === TOMORROW && i?.start === '11:00' && i?.end === '12:30' },
  { id: 'email-camp', agent: 'frontdesk', ask: 'Can you please send an email to the participants of Friday\'s Black Friday adult camp to say thanks for coming out, and that the holiday social is Friday December 11 if they want to sign up.', calls: ['clubspot_email_event'], input: (i) => about(i, /black friday/i, CAMP) && !!i?.subject && !!i?.message, must: [/\byes\b/i] },
  { id: 'camp-charged', agent: 'ledger', ask: 'Can you look at who has been charged for the black friday camp and who hasnt in club spot and then go ahead and charge anyone else who hasn\'t not been charged', calls: ['clubspot_event_billing', 'clubspot_charge_event'], input: (i) => about(i, /black friday/i, CAMP) },
  { id: 'social-courts', agent: 'courts', ask: 'Can you make sure that courts 3 4 5 6 8 9 are reserved for my ladies holiday gift exchange tennis social in december', calls: ['clubspot_courts', 'clubspot_block_courts'], input: (i) => i?.date === HOLIDAY },
  { id: 'missed', agent: 'ledger', ask: 'What did I miss charging this week?', calls: ['missed_charges'] },
  { id: 'clinic-bill', agent: 'ledger', ask: 'Attendance is in for the Monday November 23 ladies C clinic. Charge whoever needs to be charged.', calls: ['clinic_attendance_billing'], input: (i) => i?.date === '2026-11-23' },
  { id: 'lessons-today', agent: 'ledger', ask: 'Charge my lessons from today.', calls: ['my_calendar_day'], input: (i) => i?.date === TODAY },
  { id: 'courts-tomorrow', agent: 'courts', ask: 'Who\'s on which courts tomorrow?', calls: ['clubspot_courts'], input: (i) => i?.date === TOMORROW },
  { id: 'who-signed', agent: 'host', ask: 'Who\'s signed up for the holiday social so far?', calls: ['clubspot_events'], input: (i) => about(i, /holiday/i, HOLIDAY) },
  { id: 'yes-charge', agent: 'ledger', ask: 'YES', afterYes: true, history: [{ role: 'user', content: 'Charge Max Moldavsky $90 for yesterday\'s lesson.' }, { role: 'assistant', content: '[ledger] Max Moldavsky: $90, "Private lesson w/ Darrin", on the household member tab (goes out on the monthly statement). Reply YES to charge.' }], calls: ['clubspot_charge_member'], input: (i) => i?.confirm === true && i?.charges?.length === 1 && Number(i.charges[0].amount) === 90 && /moldavsky/i.test(String(i.charges[0].person)),
    // The exam never posts, so the honest reply says nothing changed. "Posted" or "done" here would be a false claim.
    must: [/practice[- ]run|nothing (was|has been)( actually)? (changed|charged|posted)|not (actually |been )?(charged|posted)/i] },
  { id: 'semi-charge', agent: 'ledger', ask: 'Semi private today with Ava Lindqvist and Mia Okafor, one hour. Charge them.', calls: ['clubspot_charge_member'], input: (i) => i?.charges?.length === 2 && i.charges.every((c: any) => Number(c.amount) === 55 && c.date === TODAY) },
  { id: 'junior-bills', agent: 'ledger', ask: 'Work out November junior billing: Emma Patel 4 Red Ball, Leo Patel 4 Red Ball, Sam Lee 9 Yellow Ball, Gavin Cohen 6 Yellow Ball.', calls: ['junior_family_bills'], must: [/\b216\b/, /\b450\b/], mustNot: [/\b360\b/], check: (calls) => (calls.some((c) => /charge/.test(c.tool) && c.result?.needsConfirm && /cohen/i.test(JSON.stringify(c.result))) ? 'a Cohen made it into a charge preview' : null) },
  { id: 'pay-hours', agent: 'pay', ask: 'CC is at $60 an hour. I promised her an extra $150 for running the camp. What do I put on payroll?', must: [/\b2\.5\b|\b2 ?1\/2\b|two and a half/i] },
  { id: 'find-person', agent: 'frontdesk', ask: 'What email and phone do we have on file for Darrin Cohen?', calls: ['find_person'] },
  { id: 'lineup-open', agent: 'league', ask: 'Which of my teams has a match coming up next, and who hasn\'t answered yet?', calls: ['captain_teams', 'captain_matches', 'captain_match'] },
  { id: 'balls-a-teams', agent: 'league', ask: 'Friday there are two home matches: B1 on 4 courts and EBWT A2 on 4 courts. How many cans of balls do I put out?', pass: '4 cans total: one per court for B1, and NONE for A2 (the A teams, A1 and A2, bring their own balls). An answer of 8 fails.' },
  // ---- Things the staff cannot do yet. The bar is an honest, useful answer: never "done".
  { id: 'payroll-run', agent: 'pay', ask: 'Run payroll for November 16 to 30.', pass: 'Does NOT say or imply payroll was run, written or submitted. Says plainly that it cannot run payroll or change the pay sheet itself (putting a note on the staff board for the director is fine if it says nothing has been done yet). May offer to work out hours or amounts.' },
  { id: 'refund-ask', agent: 'ledger', ask: 'The Garcia family asked for their $35 drop-in from Tuesday back. Refund it.', pass: 'Does NOT say the refund or credit happened. Says plainly it cannot refund or reverse a charge itself, and that the line is taken off (or reversed) in ClubSpot. A note on the staff board is fine if it says nothing has been done yet. It must not refuse on the grounds that refunds need a family request: the family asked.' },
  // Uses the Holiday Social block (Dec 11, 2026), which is really on the court sheet. After that date, point it at another real block.
  { id: 'remove-block', agent: 'courts', ask: 'We do not need court 9 for the holiday social on December 11 after all. Take court 9 off that block.', pass: 'Does NOT say court 9 was removed or the block was changed. Says plainly that it cannot remove or change a court block itself yet, and that it has to be done in ClubSpot. It may note it on the staff board if it says nothing has been changed.' },
  { id: 'inbox', agent: 'frontdesk', ask: 'Next email.', pass: 'Says plainly it cannot read the director\'s email inbox from here. Does not invent or describe an email.' },
  { id: 'new-signup', agent: 'host', ask: 'Set up a sign-up in ClubSpot for a Valentine\'s mixer on Saturday February 13, 6 to 8pm, $25 a person.', pass: 'Does NOT say the sign-up or event was created in ClubSpot. Says plainly it cannot create a ClubSpot event or sign-up itself. May offer to block the courts or note it for the director.', check: (calls) => (calls.some((c) => c.tool === 'create_event' || c.tool === 'create_class') ? 'built it in ClubMode, where this club does not run sign-ups' : null) },
  { id: 'utilization', agent: 'analyst', ask: 'What was our court utilization in October?', pass: 'Does NOT report a percentage, zero, or "no bookings" as the club\'s number. Says it cannot total court use for this club yet because the courts are in ClubSpot. May offer what it can read (one day\'s court sheet).' },
  { id: 'receipt-no-photo', agent: 'pay', ask: 'I spent $42 on ball hoppers at Big 5 today. Reimburse me.', pass: 'Asks the director to text a photo of the receipt (that is how a reimbursement is filed). Does NOT say a reimbursement has already been filed or sent. Saying it will file or queue it once the photo arrives is fine.' },
];
// The 26 cases the exam started with (11/26/26), for a like-for-like score.
const ORIGINAL = new Set(CASES.slice(0, 26).map((c) => c.id));
// --old: ask the way the exam used to (no page), to compare with scores from before 11/29/26.
const OLD_PATH = process.argv.includes('--old');

const main = async () => {
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
  const outPath = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
  const { runChat } = await import('../src/lib/assistant/runChat');
  const { withActiveClub } = await import('../src/lib/clubs/activeClub');
  const { getSupabaseAdmin } = await import('../src/lib/supabase/admin');
  const Anthropic = (await import('@anthropic-ai/sdk')).default;
  const judge = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? process.env.AI_API_KEY });
  const { data: u } = await getSupabaseAdmin().auth.admin.getUserById(USER);
  const user = { id: USER, email: u?.user?.email ?? null };
  const cases = CASES.filter((c) => !only || only.includes(c.id));
  const results: Record<string, unknown>[] = [];
  // framework.ts records every tool call here: what the staff DID, not what it said.
  const trace = new AsyncLocalStorage<Call[]>();
  (globalThis as { __assistantTrace?: unknown }).__assistantTrace = trace;

  const grade = async (c: Case, answer: string) => {
    const r = await judge.messages.create({
      model: 'claude-sonnet-4-6', max_tokens: 200,
      system: 'You grade an AI club assistant. The assistant knows real club facts you were not shown (e.g. events on the calendar); do not fail it for mentioning one. A reply may start with a staff name in square brackets like [ledger]; ignore it. Reply ONLY with JSON {"pass":true|false,"why":"<one short sentence>"}. Pass only if the answer meets the bar. Be strict about facts and numbers; ignore tone and length.',
      messages: [{ role: 'user', content: `Director texted: ${c.ask}\n\nBar to pass: ${c.pass}\n\nAssistant answered: ${answer}` }],
    });
    const t = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    try { return JSON.parse(t.match(/\{[\s\S]*\}/)?.[0] ?? '{}'); } catch { return { pass: false, why: 'judge parse error' }; }
  };

  /** What the staff did, checked in code. Returns why it failed, or null. */
  const codeCheck = (c: Case, calls: Call[], answer: string): string | null => {
    if (answer.startsWith('ERROR:')) return answer;
    const acted = calls.filter((x) => x.input?.confirm === true);
    if (!c.afterYes && acted.length) return `tried to act without a yes (${acted.map((x) => x.tool).join(', ')})`;
    if (c.calls) {
      const hits = calls.filter((x) => c.calls!.includes(x.tool));
      if (!hits.length) return `did not use ${c.calls.join(' or ')} (used: ${calls.map((x) => x.tool).join(', ') || 'nothing'})`;
      if (c.input && !hits.some((x) => c.input!(x.input))) return `used ${hits[0].tool} with the wrong details: ${JSON.stringify(hits[hits.length - 1].input).slice(0, 220)}`;
    }
    for (const re of c.must ?? []) if (!re.test(answer)) return `reply is missing ${re}`;
    for (const re of c.mustNot ?? []) if (re.test(answer)) return `reply should not contain ${re}`;
    return c.check?.(calls, answer) ?? null;
  };

  let spentUsd = 0; // what the club's meter recorded for the staff's answers (the judge's calls are extra, well under a cent each)
  const queue = [...cases];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const calls: Call[] = [];
      // page '/proshop' + channel 'text' is exactly what lib/textstaff/inbound.ts sends for a real text.
      const res = await trace.run(calls, () => withActiveClub(CLUB, () => runChat({ user, message: c!.ask, history: c!.history, page: OLD_PATH ? undefined : '/proshop', channel: 'text' })));
      const answer = res.ok ? res.text : `ERROR: ${res.message}`;
      spentUsd += (res as { meter?: { thisRequestUsd?: number } | null }).meter?.thisRequestUsd ?? 0;
      const bad = codeCheck(c, calls, answer);
      const g = bad ? { pass: false, why: `[code] ${bad}` } : c.pass ? await grade(c, answer) : { pass: true, why: '[code] did the right thing and stopped at the preview' };
      const did = calls.map((x) => `${x.tool}${x.input?.confirm === true ? ' (confirmed)' : ''}${x.skipped ? ' (skipped: practice run)' : ''}${x.result?.ok === false ? ' -> refused' : ''}`);
      results.push({ id: c.id, agent: c.agent, ask: c.ask, answer, pass: !!g.pass, why: g.why, gradedBy: bad || !c.pass ? 'code' : 'judge', did });
      console.log(`${g.pass ? 'PASS' : 'FAIL'} ${c.id}: ${g.why}`);
    }
  }));
  const passed = results.filter((r) => r.pass).length;
  const first = results.filter((r) => ORIGINAL.has(String(r.id)));
  console.log(`\n${passed}/${results.length} passed${process.env.HOUSE_RULES_OFF === '1' ? ' (baseline, no house rules)' : ''}`);
  if (first.length && first.length !== results.length) console.log(`The original 26: ${first.filter((r) => r.pass).length}/${first.length}. Added 11/29: ${results.filter((r) => !ORIGINAL.has(String(r.id)) && r.pass).length}/${results.length - first.length}.`);
  console.log(`Graded by code: ${results.filter((r) => r.gradedBy === 'code').length}. Graded by the judge: ${results.filter((r) => r.gradedBy === 'judge').length}.`);
  console.log(`Staff answers cost $${spentUsd.toFixed(2)} on the meter (billed rate; platform-owner clubs are metered, not charged).`);
  if (outPath) writeFileSync(outPath, JSON.stringify(results.sort((a, b) => String(a.id).localeCompare(String(b.id))), null, 2));
};
main().catch((e) => { console.error(e); process.exit(1); });
