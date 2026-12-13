import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import { BOXES, boxStatus, cannotUpload, documentChecklist, lastMonth, minutesDate, monthPeriod, periodFacts, titleFromFile, type DocFacts } from './documentChecklist';
import { importFinancials, mergeStatementReports } from './finImport';
import { matchingPassages, passages } from './reference';
import { filterConnectorRecords, recordCategory } from './aiPolicy';

const empty: DocFacts = { bylaws: null, rules: { found: 0, verified: 0 }, articles: null, policies: [], period: null, minutes: { approved: 0, oldest: null, newest: null, last: null }, reserve: null };
const bylaws = { file: 'Bylaws 2024.pdf', at: '2026-12-13T18:00:00Z', by: 'Pat Rivera', label: 'Bylaws, Version of 2026-12-13', sections: 48 };
const key = (f: DocFacts) => Object.fromEntries(documentChecklist(f).boxes.map((b) => [b.key, b.state]));

describe('which boxes count', () => {
  test('seven boxes in order; the packet is not a box of its own', () => {
    expect(BOXES.map((b) => b.key)).toEqual(['bylaws', 'articles', 'policies', 'pl', 'bs', 'minutes', 'reserve']);
    expect(BOXES.filter((b) => b.required).map((b) => b.key)).toEqual(['bylaws', 'pl', 'bs']);
  });
  test('nothing uploaded: 0 of 7, the bylaws are next', () => {
    const c = documentChecklist(empty);
    expect(c).toMatchObject({ done: 0, total: 7, requiredDone: false, requiredLeft: 3 });
    expect(c.next?.key).toBe('bylaws');
    expect(c.boxes.every((b) => b.state === 'not_uploaded' && !b.done)).toBe(true);
  });
  test('next is the first unfinished box in order, recommended ones included', () => {
    const c = documentChecklist({ ...empty, bylaws, rules: { found: 12, verified: 3 } });
    expect(c.done).toBe(1);
    expect(c.next?.key).toBe('articles');
  });
  test('required done is the setup checklist’s test: bylaws, income statement and balance sheet', () => {
    const period = periodFacts({ label: 'November 2026', status: 'draft', source_file: 'nov.xlsx', import_report: { untied: 0, flagged: [] } }, { pl: 120, bs: 30 });
    const c = documentChecklist({ ...empty, bylaws, rules: { found: 5, verified: 5 }, period });
    expect(c).toMatchObject({ done: 3, requiredDone: true, requiredLeft: 0 });
    expect(c.next?.key).toBe('articles');
  });
});

describe('statuses', () => {
  test('uploaded line: file, date, who', () => {
    const b = boxStatus({ ...empty, bylaws, rules: { found: 12, verified: 3 } }, BOXES[0]);
    expect(b.state).toBe('uploaded');
    expect(b.uploaded).toBe('Dec 13, 2026 by Pat Rivera · Bylaws 2024.pdf');
    expect(b.details).toEqual(['48 sections, searchable by directors.', '12 voting and approval rules found, 9 waiting for the secretary to check.']);
  });
  test('bylaws with no rules found yet need a look, and still count as uploaded', () => {
    const c = documentChecklist({ ...empty, bylaws });
    expect(c.boxes[0].state).toBe('needs_look');
    expect(c.boxes[0].needs).toMatch(/Governance page/);
    expect(c.done).toBe(1);
  });
  test('a total that doesn’t tie flags the income statement box', () => {
    const period = periodFacts({ label: 'November 2026', status: 'draft', source_file: 'nov.xlsx', import_report: { untied: 2, flagged: [{}, {}, {}] } }, { pl: 120, bs: 0 });
    const b = documentChecklist({ ...empty, period }).boxes.find((x) => x.key === 'pl')!;
    expect(b.state).toBe('needs_look');
    expect(b.needs).toBe('2 totals in the file don’t match the lines above them. Check the import on the Financials page.');
    expect(b.details).toContain('3 lines flagged for the treasurer to look at.');
  });
  test('no person or file on record (the sample\'s seeded rows): the label stands in', () => {
    const b = boxStatus({ ...empty, bylaws: { file: null, at: '2026-11-01T18:00:00Z', by: null, label: 'Bylaws, Amended 2024', sections: 60 }, rules: { found: 9, verified: 9 } }, BOXES[0]);
    expect(b.uploaded).toBe('Nov 1, 2026 · Bylaws, Amended 2024');
  });
});

describe('balance sheet ticked from the income statement file', () => {
  test('one file with both statements ticks boxes 4 and 5 and says so', () => {
    const period = periodFacts({ label: 'November 2026', status: 'draft', source_file: 'Nov package.xlsx', import_report: { untied: 0, flagged: [] } }, { pl: 120, bs: 30 });
    expect(period.combined).toBe(true);
    const s = key({ ...empty, period });
    expect(s.pl).toBe('uploaded');
    expect(s.bs).toBe('uploaded');
    const bs = boxStatus({ ...empty, period }, BOXES[4]);
    expect(bs.details[0]).toBe('Found in Nov package.xlsx, the same file as the income statement: 30 lines for November 2026.');
  });
  test('an income statement alone leaves the balance sheet open, and it is next', () => {
    const period = periodFacts({ label: 'November 2026', status: 'draft', source_file: 'pl.xlsx', import_report: { untied: 0 } }, { pl: 120, bs: 0 });
    const c = documentChecklist({ ...empty, bylaws, rules: { found: 1, verified: 0 }, policies: [{ file: 'a.pdf', at: null, by: null, title: 'A', sections: 4 }], articles: { ...bylaws, label: 'Articles' }, period });
    expect(c.boxes.find((b) => b.key === 'bs')!.done).toBe(false);
    expect(c.next?.key).toBe('bs');
    expect(c.requiredDone).toBe(false);
  });
  test('a packet with no balance sheet in it ticks box 4 only', () => {
    const csv = 'Account,Actual,Budget\nDues,1000,900\nGolf,500,600\n';
    const parsed = importFinancials(csv, 'auto');
    expect(parsed.lines.every((l) => l.statement === 'pl')).toBe(true);
    const period = periodFacts({ label: 'November 2026', status: 'draft', source_file: 'packet.pdf', import_report: parsed.report }, { pl: parsed.lines.length, bs: 0 });
    expect(key({ ...empty, period })).toMatchObject({ pl: 'uploaded', bs: 'not_uploaded' });
  });
  test('a balance sheet uploaded separately is from its own file, not "found in" the income statement', () => {
    const pl = importFinancials('Account,Actual\nDues,1000\nGolf,500\n', 'auto');
    const bs = importFinancials('Account,Actual\nASSETS,\nCash,700\nReceivables,300\n', 'auto');
    expect(bs.lines.every((l) => l.statement === 'bs')).toBe(true);
    const merged = mergeStatementReports(pl.report, 'nov-pl.xlsx', bs.report, ['bs'], 'nov-bs.xlsx');
    expect(merged.sourceLabel).toBe('nov-pl.xlsx and nov-bs.xlsx');
    expect(merged.report.totals.pl.lines).toBe(2);
    expect(merged.report.totals.bs.lines).toBe(2);
    expect(merged.report.lines).toBe(4);
    const period = periodFacts({ label: 'November 2026', status: 'draft', source_file: merged.sourceLabel, import_report: merged.report }, { pl: 2, bs: 2 });
    expect(period).toMatchObject({ combined: false, pl: { file: 'nov-pl.xlsx' }, bs: { file: 'nov-bs.xlsx' } });
    const box = boxStatus({ ...empty, period }, BOXES[4]);
    expect(box.uploaded).toMatch(/^nov-bs\.xlsx/);
    expect(box.details[0]).toBe('November 2026: 2 balance sheet lines.');
  });
  test('replacing the balance sheet again keeps the income statement’s part', () => {
    const pl = importFinancials('Account,Actual\nDues,1000\n', 'auto');
    const bs1 = importFinancials('Account,Actual\nASSETS,\nCash,700\n', 'auto');
    const bs2 = importFinancials('Account,Actual\nASSETS,\nCash,800\nInvestments,50\n', 'auto');
    const once = mergeStatementReports(pl.report, 'pl.xlsx', bs1.report, ['bs'], 'bs-v1.xlsx').report;
    const twice = mergeStatementReports(once, 'pl.xlsx and bs-v1.xlsx', bs2.report, ['bs'], 'bs-v2.xlsx');
    expect(twice.sourceLabel).toBe('pl.xlsx and bs-v2.xlsx');
    expect(twice.report.totals.bs.lines).toBe(2);
    expect(twice.report.by_statement).toMatchObject({ pl: { source: 'pl.xlsx' }, bs: { source: 'bs-v2.xlsx' } });
  });
});

describe('the sample board’s statuses come from its records', () => {
  // The sample club as seeded (demo/seed.ts): bylaws with rules, one approved package holding both statements,
  // ten sets of approved minutes, nothing else. Nothing on the page is set by hand.
  const sample: DocFacts = {
    ...empty,
    bylaws: { file: null, at: '2026-11-01T18:00:00Z', by: null, label: 'Bylaws, Amended and restated', sections: 70 },
    rules: { found: 14, verified: 12 },
    period: periodFacts({ label: 'January–November 2026', status: 'approved', source_file: 'Nov 2026 board package (fictional sample).pdf', import_report: { untied: 0, flagged: [] } }, { pl: 24, bs: 10 }),
    minutes: { approved: 10, oldest: '2022-06-14', newest: '2026-10-14', last: null },
  };
  test('4 of 7: bylaws, both statements from the package, minutes; the rest not uploaded', () => {
    const c = documentChecklist(sample);
    expect(c.done).toBe(4);
    expect(key(sample)).toEqual({ bylaws: 'uploaded', articles: 'not_uploaded', policies: 'not_uploaded', pl: 'uploaded', bs: 'uploaded', minutes: 'uploaded', reserve: 'not_uploaded' });
    expect(c.next?.key).toBe('articles');
    expect(c.requiredDone).toBe(true);
  });
  test('minutes on file without an upload say how many and the span', () => {
    const m = boxStatus(sample, BOXES[5]);
    expect(m.uploaded).toBe('10 sets of approved minutes');
    expect(m.details).toEqual(['10 sets of approved minutes on file, Jun 14, 2022 to Oct 14, 2026.']);
  });
  test('the approved package says the treasurer approved it', () => {
    expect(boxStatus(sample, BOXES[3]).details).toContain('The treasurer approved the brief for this month.');
  });
});

describe('who can upload', () => {
  test('the line matches the server’s checks', () => {
    expect(cannotUpload(BOXES[0])).toBe('Only the GM, the president, the secretary or a Boardroom administrator can upload the bylaws.');
    expect(cannotUpload(BOXES[3])).toBe('Only the GM, the treasurer, the president, the secretary or a Boardroom administrator can upload financial statements.');
    expect(cannotUpload(BOXES[6])).toBe('Only the GM, the treasurer, the president, the secretary or a Boardroom administrator can upload the reserve study.');
  });
});

describe('helpers', () => {
  test('last month, across the new year', () => {
    expect(lastMonth('2026-12-13')).toBe('2026-11');
    expect(lastMonth('2027-01-05')).toBe('2026-12');
  });
  test('a month becomes the period fin_import expects', () => {
    expect(monthPeriod('2026-11')).toEqual({ label: 'November 2026', period_start: '2026-11-01', period_end: '2026-11-30' });
    expect(monthPeriod('2028-02')?.period_end).toBe('2028-02-29');
    expect(monthPeriod('2026-13')).toBeNull();
  });
  test('a title from the file name', () => {
    expect(titleFromFile('Board_Policy_Reserves.pdf')).toBe('Board Policy Reserves');
    expect(titleFromFile('Club Rules-2025.docx')).toBe('Club Rules - 2025');
  });
  test('the meeting date of a set of minutes', () => {
    expect(minutesDate('OAK VALLEY CLUB\nMinutes of the Regular Meeting of the Board of Directors\nTuesday, March 14, 2024, 6:00 p.m.')).toBe('2024-03-14');
    expect(minutesDate('Board meeting held 14 March 2024 at the clubhouse')).toBe('2024-03-14');
    expect(minutesDate('Meeting date: 3/14/2024')).toBe('2024-03-14');
    expect(minutesDate('Board minutes, Sept. 9, 2025')).toBe('2025-09-09');
    expect(minutesDate('No date in the text at all.', 'Board_Minutes_2023-10-11.pdf')).toBe('2023-10-11');
    expect(minutesDate('Minutes for March 2024 only', 'minutes.pdf')).toBeNull();
    expect(minutesDate('February 30, 2024')).toBeNull();
  });
});

describe('the reserve study is searchable, for the right people', () => {
  const study = `RESERVE STUDY\n\nPool resurfacing is expected in 2028 at an estimated cost of $180,000.\n\nTennis courts 1 to 8 resurfacing is due in 2027.\n\n${'Inflation is assumed at 3 percent per year. '.repeat(60)}`;
  test('passages of about a page', () => {
    const ps = passages(study);
    expect(ps.length).toBeGreaterThan(1);
    expect(ps.every((p) => p.body.length <= 1500)).toBe(true);
    expect(ps[0].ref).toBe(`Part 1 of ${ps.length}`);
  });
  test('only passages matching two of the question’s words', () => {
    expect(matchingPassages(study, 'When is the pool resurfacing due?')[0].body).toMatch(/Pool resurfacing/);
    expect(matchingPassages(study, 'How many directors make a quorum?')).toEqual([]);
  });
  test('the connector treats it as a financial summary, withheld when the club doesn’t share those', () => {
    expect(recordCategory({ kind: 'reserve study (uploaded report)' })).toBe('fin_summaries');
    const org = { settings: { ai_permissions: { mode: 'boardroom_ai_personal', personal: { bylaws: true, decisions: true, minutes: true, agendas: true, fin_summaries: false, fin_detailed: false } } } };
    expect(filterConnectorRecords(org as any, [{ kind: 'reserve study (uploaded report)', title: 'Reserve study' }]).withheld).toBe(1);
  });
});

describe('the page’s wording follows the house rules', () => {
  const files = ['../../components/boardroom/DocumentSetup.tsx', '../../app/boardroom/app/setup/documents/page.tsx'].map((f) => readFileSync(path.join(__dirname, f), 'utf8'));
  const copy = [...BOXES.flatMap((b) => [b.name, b.what, b.formats]), ...files];
  test('the heading is exactly as chosen', () => {
    expect(files[1]).toContain('To begin, upload your club&apos;s documents here:');
  });
  test('no marketing words, exclamation marks in copy, arrows or em dashes', () => {
    for (const t of copy) {
      expect(t).not.toMatch(/\b(seamless|effortless|unlock|empower|supercharge)/i);
      expect(t).not.toMatch(/[→—]/);
    }
    for (const b of BOXES) expect(`${b.name} ${b.what} ${b.formats}`).not.toMatch(/!/);
  });
});
