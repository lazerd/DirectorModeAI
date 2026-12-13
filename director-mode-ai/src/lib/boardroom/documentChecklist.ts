/**
 * The guided document upload (/boardroom/app/setup/documents): which boxes there are, what goes in each,
 * and where each one stands. Pure (no database), so the page, the setup checklist and the tests agree.
 *
 * Seven boxes count toward "n of 7 uploaded". The full monthly packet is not a box of its own: it is
 * another way to fill boxes 4 and 5, and each is ticked only for the statement the importer actually
 * found in the file. A box's state comes from the club's records, never from the browser, so the sample
 * board shows its real state.
 */

export type BoxKey = 'bylaws' | 'articles' | 'policies' | 'pl' | 'bs' | 'minutes' | 'reserve';
export type BoxGroup = 'governing' | 'financial';

export type BoxCopy = {
  key: BoxKey;
  name: string;
  required: boolean;
  /** Which file goes here and where a GM usually gets it. */
  what: string;
  formats: string;
  /** Who can upload it, for the "only ... can" line. */
  group: BoxGroup;
  multiple?: boolean;
};

export const FORMATS_DOC = 'PDF or Word (.docx), up to 4 MB. A scanned PDF has no text in it and can’t be read.';
export const FORMATS_FIN = 'Excel (.xlsx), CSV, or a PDF with a text layer, up to 4 MB. A scanned PDF can’t be read.';

export const BOXES: BoxCopy[] = [
  { key: 'bylaws', name: 'Bylaws', required: true, group: 'governing',
    what: 'The current bylaws with every amendment, in one file. The secretary or the club’s attorney usually has the latest copy.', formats: FORMATS_DOC },
  { key: 'articles', name: 'Articles of incorporation', required: false, group: 'governing',
    what: 'The articles the club filed with the state, with any amendments. They are usually kept with the club’s corporate records or by its attorney.', formats: FORMATS_DOC },
  { key: 'policies', name: 'Board policies and club rules', required: false, group: 'governing', multiple: true,
    what: 'Board policies (for example the reserve or investment policy) and the rules members follow. Upload each one as its own file; each needs its own headings or numbered sections.', formats: FORMATS_DOC },
  { key: 'pl', name: 'Income statement', required: true, group: 'financial',
    what: 'Last month’s income statement (P&L), ideally the budget-versus-actual report. Use the Excel or CSV export from your accounting system (Jonas, Clubessential, Northstar, QuickBooks and others). Your controller or accountant can send it.', formats: `${FORMATS_FIN} Budget and prior-year columns are found by their headings.` },
  { key: 'bs', name: 'Balance sheet', required: true, group: 'financial',
    what: 'The balance sheet for the same month, from the same accounting system.', formats: FORMATS_FIN },
  { key: 'minutes', name: 'Past board minutes', required: false, group: 'governing', multiple: true,
    what: 'Minutes the board approved, one file per meeting. The last two or three years is plenty. The secretary usually keeps them.', formats: FORMATS_DOC },
  { key: 'reserve', name: 'Reserve study', required: false, group: 'financial',
    what: 'The most recent reserve study from your reserve specialist or engineer.', formats: FORMATS_DOC },
];

/** Who may upload each group, matching the server's checks (extract and act routes). */
export const WHO_CAN: Record<BoxGroup, string> = {
  governing: 'the GM, the president, the secretary or a Boardroom administrator',
  financial: 'the GM, the treasurer, the president, the secretary or a Boardroom administrator',
};
/** What the "Only ... can upload" line calls each box. */
export const BOX_NOUN: Record<BoxKey, string> = {
  bylaws: 'the bylaws', articles: 'the articles', policies: 'policies and rules', pl: 'financial statements', bs: 'financial statements', minutes: 'past minutes', reserve: 'the reserve study',
};
export const cannotUpload = (b: BoxCopy) => `Only ${WHO_CAN[b.group]} can upload ${BOX_NOUN[b.key]}.`;

/* ---------------- facts from the records ---------------- */

export type Upload = { file: string | null; at: string | null; by: string | null };
export type StatementFacts = { lines: number; file: string | null; untied: number };
export type PeriodFacts = {
  label: string; status: string; flagged: number; at: string | null; by: string | null;
  pl: StatementFacts; bs: StatementFacts;
  /** Both statements came from one file (a combined export or a full packet). */
  combined: boolean;
};
export type DocFacts = {
  bylaws: (Upload & { label: string; sections: number }) | null;
  rules: { found: number; verified: number };
  articles: (Upload & { label: string; sections: number }) | null;
  policies: (Upload & { title: string; sections: number })[];
  period: PeriodFacts | null;
  minutes: { approved: number; oldest: string | null; newest: string | null; last: Upload | null };
  reserve: (Upload & { title: string }) | null;
};

/**
 * One period's statements from its stored import: the line counts by statement, and which file each came from.
 * An import that added one statement to a period records it under import_report.by_statement (fin_import with
 * keep_other); an ordinary import is one file, so both statements share its name and its tie-out count.
 */
export function periodFacts(p: { label: string; status: string; source_file?: string | null; source_note?: string | null; created_at?: string | null; import_report?: any }, counts: { pl: number; bs: number }, by: string | null = null, at: string | null = null): PeriodFacts {
  const r = p.import_report ?? {};
  const file = p.source_file || p.source_note || null;
  const parts = r.by_statement as Record<'pl' | 'bs', { source?: string; untied?: number; flagged?: number } | undefined> | undefined;
  const pl: StatementFacts = { lines: counts.pl, file: parts ? parts.pl?.source ?? null : file, untied: parts ? Number(parts.pl?.untied ?? 0) : Number(r.untied ?? 0) };
  const bs: StatementFacts = { lines: counts.bs, file: parts ? parts.bs?.source ?? null : file, untied: parts ? Number(parts.bs?.untied ?? 0) : 0 };
  const combined = counts.pl > 0 && counts.bs > 0 && (!parts || (!!pl.file && pl.file === bs.file));
  return { label: p.label, status: p.status, flagged: Array.isArray(r.flagged) ? r.flagged.length : 0, at: at ?? p.created_at ?? null, by, pl, bs, combined };
}

/** What an upload attaches to: the document a new file becomes a version of, and the month already imported. */
export type DocTargets = {
  bylawsId: string | null; articlesId: string | null;
  policies: { id: string; title: string; kind: string }[];
  /** The latest imported month: the balance sheet box adds to it, so both statements sit in one period. */
  period: { label: string; period_start: string; period_end: string } | null;
};

/* ---------------- the checklist ---------------- */

export type BoxState = 'not_uploaded' | 'uploaded' | 'needs_look';
export type BoxStatus = BoxCopy & {
  state: BoxState;
  done: boolean;
  /** "Bylaws 2024.pdf, Dec 13, 2026, by Pat Rivera" */
  uploaded: string | null;
  /** Why it needs a look (the file is in, something in it needs checking). */
  needs: string | null;
  /** A line or two about what was found. */
  details: string[];
};

const fmtDay = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: iso.length === 10 ? 'UTC' : 'America/Los_Angeles' }) : '');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "Dec 12, 2026 by Pat Rivera · bylaws.pdf": when and who first, then the file on its own line. */
export const uploadedLine = (u: Upload, fallback: string) => [[fmtDay(u.at), u.by ? `by ${u.by}` : ''].filter(Boolean).join(' '), u.file || fallback].filter(Boolean).join(' · ');

export function boxStatus(f: DocFacts, b: BoxCopy): BoxStatus {
  const base = { ...b, state: 'not_uploaded' as BoxState, done: false, uploaded: null as string | null, needs: null as string | null, details: [] as string[] };
  const up = (u: Upload, fallback: string, details: string[], needs: string | null = null): BoxStatus => ({ ...base, done: true, state: needs ? 'needs_look' : 'uploaded', uploaded: uploadedLine(u, fallback), needs, details });
  const p = f.period;
  switch (b.key) {
    case 'bylaws': {
      if (!f.bylaws) return base;
      const r = f.rules;
      const waiting = Math.max(0, r.found - r.verified);
      const details = [`${plural(f.bylaws.sections, 'section')}, searchable by directors.`];
      if (r.found) details.push(`${plural(r.found, 'voting and approval rule')} found${waiting ? `, ${waiting} waiting for the secretary to check` : ', all checked by the secretary'}.`);
      return up(f.bylaws, f.bylaws.label, details, r.found ? null : 'No voting or approval rules have been found in them yet. The secretary can find them on the Governance page.');
    }
    case 'articles':
      return f.articles ? up(f.articles, f.articles.label, [`${plural(f.articles.sections, 'section')}, searchable by directors.`]) : base;
    case 'policies': {
      if (!f.policies.length) return base;
      const last = [...f.policies].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))[0];
      return up(last, last.title, [`${plural(f.policies.length, 'document')} on file: ${f.policies.map((x) => x.title).join(', ')}.`]);
    }
    case 'pl': {
      if (!p || !p.pl.lines) return base;
      const details = [`${p.label}: ${plural(p.pl.lines, 'income statement line')}${p.combined ? ` and ${plural(p.bs.lines, 'balance sheet line')}` : ''}.`];
      if (p.flagged) details.push(`${plural(p.flagged, 'line')} flagged for the treasurer to look at.`);
      details.push(p.status === 'approved' ? 'The treasurer approved the brief for this month.' : 'The treasurer approves the brief before directors see it.');
      const needs = p.pl.untied ? `${plural(p.pl.untied, 'total')} in the file ${p.pl.untied === 1 ? 'doesn’t' : 'don’t'} match the lines above ${p.pl.untied === 1 ? 'it' : 'them'}. Check the import on the Financials page.` : null;
      return up({ file: p.pl.file, at: p.at, by: p.by }, p.label, details, needs);
    }
    case 'bs': {
      if (!p || !p.bs.lines) return base;
      const details = [p.combined && p.pl.lines
        ? `Found in ${p.bs.file ?? 'the same file'}, the same file as the income statement: ${plural(p.bs.lines, 'line')} for ${p.label}.`
        : `${p.label}: ${plural(p.bs.lines, 'balance sheet line')}.`];
      const needs = p.bs.untied ? `${plural(p.bs.untied, 'total')} in the file ${p.bs.untied === 1 ? 'doesn’t' : 'don’t'} match the lines above ${p.bs.untied === 1 ? 'it' : 'them'}. Check the import on the Financials page.` : null;
      return up({ file: p.bs.file, at: p.at, by: p.by }, p.label, details, needs);
    }
    case 'minutes': {
      const m = f.minutes;
      if (!m.approved) return base;
      const span = m.oldest && m.newest && m.oldest !== m.newest ? `, ${fmtDay(m.oldest)} to ${fmtDay(m.newest)}` : m.newest ? `, ${fmtDay(m.newest)}` : '';
      const details = [`${plural(m.approved, 'set')} of approved minutes on file${span}.`];
      return m.last ? up(m.last, 'Minutes', details) : { ...base, done: true, state: 'uploaded', uploaded: `${plural(m.approved, 'set')} of approved minutes`, details };
    }
    case 'reserve':
      return f.reserve ? up(f.reserve, f.reserve.title, []) : base;
  }
}

export function documentChecklist(f: DocFacts) {
  const boxes = BOXES.map((b) => boxStatus(f, b));
  const done = boxes.filter((b) => b.done).length;
  const required = boxes.filter((b) => b.required);
  return {
    boxes, done, total: boxes.length,
    requiredDone: required.every((b) => b.done),
    requiredLeft: required.filter((b) => !b.done).length,
    next: boxes.find((b) => !b.done) ?? null,
  };
}

/* ---------------- helpers for the upload page ---------------- */

/** The month before `today` (YYYY-MM-DD), as YYYY-MM: the default "which month" for last month's statements. */
export function lastMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** "2026-11" → the period fin_import expects: { label: 'November 2026', period_start: '2026-11-01', period_end: '2026-11-30' }. */
export function monthPeriod(ym: string): { label: string; period_start: string; period_end: string } | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return null;
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { label, period_start: `${ym}-01`, period_end: `${ym}-${String(last).padStart(2, '0')}` };
}

/** "Board_Policy-Reserves.pdf" → "Board Policy Reserves": a document title from its file name. */
export function titleFromFile(name: string): string {
  const t = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' ').trim();
  return (t || 'Untitled').slice(0, 120);
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const iso = (y: number, m: number, d: number) => {
  if (y < 1950 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/**
 * The meeting date of a set of minutes: the first full date near the top of the text ("March 14, 2024",
 * "14 March 2024", "3/14/2024", "2024-03-14"), else one in the file name. Null when there isn't one: the
 * person then enters it. Never a guess from a month alone.
 */
export function minutesDate(text: string, fileName = ''): string | null {
  const find = (s: string): string | null => {
    const mon = MONTHS.map((m) => `${m}|${m === 'september' ? 'sept\\.?|' : ''}${m.slice(0, 3)}\\.?`).join('|');
    const tests: [RegExp, (m: RegExpExecArray) => string | null][] = [
      [new RegExp(`\\b(${mon})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i'), (m) => iso(+m[3], monthOf(m[1]), +m[2])],
      [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${mon}),?\\s+(\\d{4})\\b`, 'i'), (m) => iso(+m[3], monthOf(m[2]), +m[1])],
      [/\b(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})\b/, (m) => iso(+m[1], +m[2], +m[3])],
      [/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/, (m) => iso(+m[3], +m[1], +m[2])],
    ];
    let best: { at: number; v: string } | null = null;
    for (const [re, conv] of tests) {
      const m = re.exec(s);
      const v = m ? conv(m) : null;
      if (m && v && (!best || m.index < best.at)) best = { at: m.index, v };
    }
    return best?.v ?? null;
  };
  return find(String(text ?? '').slice(0, 800)) ?? find(fileName.replace(/[_]+/g, ' '));
}
const monthOf = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().replace(/\.$/, '').slice(0, 3))) + 1;
