import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import { aiPolicy, financialAccessLabel, NEVER_SHARED, personalReadsFor } from './aiPolicy';
import { securityOpRefusal } from './security';
import { benchmarkView, cleanFigures, cleanFilters } from './benchmarksView';
import { motionStateText, stageNotice } from './voting';
import { quoteSubject, requestedQuote, shapeAnswer } from './verbatim';
import type { BenchRow } from './benchmarks';

const src = (p: string) => readFileSync(path.join(__dirname, '../..', p), 'utf8');

/* ---------- A. Security & Access: officers change, everyone else reads ---------- */
describe('Security & Access is read-only for a regular director, on the server too', () => {
  const riley = { manage: false, gm: false };
  const pat = { manage: true, gm: false };
  const chris = { manage: false, gm: true };
  test('a regular director is refused every change, on the sample club as well', () => {
    for (const demo of [false, true]) {
      expect(securityOpRefusal('ai_policy_set', { ...riley, demo })).toMatch(/Only the president, secretary, GM/);
      expect(securityOpRefusal('access_remove', { ...riley, demo })).toMatch(/Only the president, secretary or an administrator/);
      expect(securityOpRefusal('connector_revoke', { ...riley, demo })).toMatch(/someone else’s connection/);
    }
    expect(securityOpRefusal('ai_policy_set', { ...riley, demo: true })).toMatch(/Act as/);
  });
  test('officers keep their powers; a person may sign out their own assistant', () => {
    expect(securityOpRefusal('ai_policy_set', pat)).toBeNull();
    expect(securityOpRefusal('access_remove', pat)).toBeNull();
    expect(securityOpRefusal('ai_policy_set', chris)).toBeNull();
    expect(securityOpRefusal('access_remove', chris)).not.toBeNull(); // the GM sets AI policy but doesn't remove people
    expect(securityOpRefusal('connector_revoke', { ...riley, self: true })).toBeNull();
  });
  test('the route and the screen have no sample-club bypass', () => {
    const route = src('app/api/boardroom/security/route.ts');
    expect(route).not.toMatch(/!s\.org\.is_demo &&/);
    expect(route.match(/securityOpRefusal\(/g)?.length).toBe(3);
    const page = src('app/boardroom/app/security/page.tsx');
    expect(page).not.toMatch(/\|\| demo;/);
    expect(page).toMatch(/SECURITY_READ_ONLY_NOTE/);
    expect(src('components/boardroom/SecurityClient.tsx')).toMatch(/const editable = canEdit;/);
  });
  test('the connections count is the list it sits above', () => {
    expect(src('app/boardroom/app/security/page.tsx')).toMatch(/label: 'Personal AI connections', value: connections\.length/);
  });
  test('partial financial access is labeled exactly', () => {
    const p = (fin_summaries: boolean, fin_detailed: boolean) => aiPolicy({ settings: { ai_permissions: { mode: 'boardroom_ai_personal', personal: { bylaws: true, fin_summaries, fin_detailed } } } });
    expect(financialAccessLabel(p(true, false))).toBe('Financial summaries allowed; detailed statements off');
    expect(financialAccessLabel(p(true, true))).toBe('Financial summaries and detailed statements allowed');
    expect(financialAccessLabel(p(false, false))).toBe('Off');
    expect(financialAccessLabel(aiPolicy({ settings: { ai_permissions: { mode: 'boardroom_ai' } } }))).toMatch(/^Off/);
  });
});

/* ---------- B. Benchmarks: no figures in the address ---------- */
describe('Benchmarks keep typed figures out of the URL', () => {
  test('the page reads no searchParams and the client never touches the address', () => {
    const page = src('app/boardroom/app/benchmarks/page.tsx');
    expect(page).not.toMatch(/searchParams/);
    const client = src('components/boardroom/BenchmarksClient.tsx');
    expect(client).not.toMatch(/useRouter|useSearchParams|window\.history|window\.location|URLSearchParams|method="get"/i);
    expect(client).toMatch(/method: 'POST'/);
    // Every filter has a visible label.
    expect(client.match(/<label className="flex flex-col/g)?.length).toBe(4);
  });
  test('the API logs no body or figures', () => {
    const route = src('app/api/boardroom/benchmarks/route.ts');
    expect(route).not.toMatch(/console\.\w+\([^)]*\b(b|figures|body)\b/);
  });
  test('only the six figure fields and known filters get through', () => {
    expect(cleanFigures({ rev: '2,350,000', evil: 'x', exp: '' })).toEqual({ rev: '2,350,000' });
    expect(cleanFigures(null)).toBeNull();
    expect(cleanFilters({ type: 'yacht', band: 'nope', recent: '5', area: 'state' })).toEqual({ type: 'yacht', band: undefined, recent: '5', area: 'state' });
  });
  test('typed figures produce the comparison', () => {
    const rows: BenchRow[] = Array.from({ length: 20 }, (_, i) => ({ ein: String(100 + i), tax_year: 2025, name: `Club ${i}`, state: 'CA', club_type: 'swim_tennis', revenue: 2_000_000 + i * 10_000, expenses: 1_900_000, assets: 3_000_000, liabilities: 1_000_000, net_assets: null, program_revenue: null, investment_income: null, salaries: 1_000_000, payroll_tax: 0, mortgage: 500_000 }));
    const v = benchmarkView(rows, { name: 'Oak Valley', state: 'CA', ein: null, settings: { club_type: 'swim_tennis' } }, { figures: { rev: '2,100,000' } }, new Date('2026-12-12T12:00:00Z'));
    expect(v.typed).toBe(true);
    expect(v.unique).toBe(20);
    expect(benchmarkView(rows, { name: 'Oak Valley', state: 'CA', ein: null }, { figures: null }).club).toBeNull();
  });
});

/* ---------- C. Claims say what is enforced ---------- */
describe('public claims match the code', () => {
  test('discipline: recognized discipline is locked; nothing says "always"', () => {
    const d = NEVER_SHARED.find((x) => x.what === 'Member discipline')!;
    expect(d.how).toMatch(/recognizes/);
    expect(d.how).not.toMatch(/always/);
    expect(src('app/boardroom/security/page.tsx')).not.toMatch(/always marked executive session/);
  });
  test('the security page separates the three AI channels and links Boardroom support', () => {
    const page = src('app/boardroom/security/page.tsx');
    expect(page).toMatch(/1\. Ask the Club/);
    expect(page).toMatch(/2\. Drafting and document import/);
    expect(page).toMatch(/3\. A director’s own ChatGPT or Claude/);
    expect(page).not.toMatch(/href="\/support"/);
  });
  test('the landing page qualifies personal AI', () => {
    expect(src('app/boardroom/page.tsx')).toMatch(/turns the connection on and a director’s ChatGPT or Claude plan supports custom connectors/);
  });
  test('Home names only what the club and the role allow', () => {
    const sample = aiPolicy({ is_demo: true });
    expect(personalReadsFor(sample, true)).toContain('approved financial summaries');
    expect(personalReadsFor(sample, true)).not.toContain('detailed financial statements');
    expect(personalReadsFor(sample, false)).not.toContain('approved financial summaries');
    expect(personalReadsFor(aiPolicy({ settings: { ai_permissions: { mode: 'boardroom_ai' } } }), true)).toEqual([]);
  });
});

/* ---------- D/E. Privacy, terms and support agree ---------- */
describe('privacy, terms and support', () => {
  test('one cancellation policy: paid period, at least 90 days after service ends, deletion on request', () => {
    for (const p of ['app/boardroom/privacy/page.tsx', 'app/boardroom/terms/page.tsx']) {
      const s = src(p);
      expect(s).toMatch(/at least 90 days after service ends/);
      expect(s).toMatch(/written request from an officer of record/);
      expect(s).toMatch(/retention schedule/);
    }
    expect(src('app/boardroom/terms/page.tsx')).toMatch(/Refunds aren’t automatic/);
    expect(src('app/boardroom/terms/page.tsx')).not.toMatch(/After that we delete/);
  });
  test('no Boardroom page sends buyers to the Racquets IRL support page', () => {
    for (const p of ['app/boardroom/security/page.tsx', 'app/boardroom/privacy/page.tsx', 'app/boardroom/terms/page.tsx', 'components/boardroom/Legal.tsx', 'app/boardroom/page.tsx', 'app/boardroom/support/page.tsx']) {
      expect(src(p)).not.toMatch(/href="\/support"/);
    }
    expect(src('components/boardroom/Legal.tsx')).toMatch(/href="\/boardroom\/support"/);
  });
});

/* ---------- F. Packet: neutral executive-session heading ---------- */
describe('board packet', () => {
  test('an executive-session item never shows its own title', () => {
    const page = src('app/boardroom/app/meetings/[id]/packet/page.tsx');
    expect(page).toMatch(/Executive session item/);
    expect(page).not.toMatch(/Executive session: \{a\.title\}/);
  });
});

/* ---------- G. Ask: the requested quote first; precise motion state ---------- */
describe('Ask', () => {
  const Q = 'Quote the exact funding plan instruction for early payment. Has the board awarded the contract yet?';
  const contract = { source_id: 'S3', quote: 'The board may award contracts over $50,000 only by a vote of the board.', label: 'Bylaws, Section 6.4 (Contracts)', kind: 'bylaws' };
  const plan = { source_id: 'S20', quote: 'If the contractor is paid early, transfer $1,200 from the operating account to the reserve that month.', label: 'Board packet: Resurface Courts 1–8 (Treasurer’s funding plan)', kind: 'packet' };
  test('the subject comes from the sentence that asks for the quote only', () => {
    expect(quoteSubject(Q)).toEqual(expect.arrayContaining(['fundi', 'plan', 'early']));
    expect(quoteSubject(Q)).not.toContain('contr');
  });
  test('the funding plan quote leads even when the contract record was cited first', () => {
    expect(requestedQuote(Q, [contract, plan])).toBe(plan);
    const s = shapeAnswer(Q, { headline: 'No. No contract has been awarded.', why: 'x', status: 'supported', citations: [contract, plan] });
    expect(s.lead).toEqual([plan]);
    expect(s.rest).toEqual([contract]);
    expect(s.headline).toBe('No. No contract has been awarded.');
  });
  test('motion state: advance indications are not "open for voting"', () => {
    const meeting = { starts_at: '2026-12-15T18:00:00-08:00' };
    const now = new Date('2026-12-12T12:00:00Z').getTime();
    const t = motionStateText({ status: 'open', method: 'roll_call', meeting_id: 'm' }, meeting, now);
    expect(t).toBe('Not decided. Directors can indicate their preferences now (advance indications, not votes). The board will vote on December 15.');
    expect(t).not.toMatch(/open for voting/i);
    expect(motionStateText({ status: 'open', method: 'secret_ballot', meeting_id: 'm' }, meeting, now)).not.toMatch(/preferences/);
    expect(motionStateText({ status: 'draft', method: 'roll_call', meeting_id: 'm' }, meeting, now)).toMatch(/draft/);
    expect(stageNotice('awaiting_meeting', 'Dec 15', 'roll_call')!.body).toMatch(/indicate their preferences/);
    expect(src('lib/boardroom/ask.ts')).not.toMatch(/- Open for voting/);
  });
});
