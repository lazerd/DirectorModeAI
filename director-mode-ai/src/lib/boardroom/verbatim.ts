/**
 * Did the person ask for the exact words? ("Quote section 6.11", "What's the exact wording…",
 * "word for word", "verbatim".) Then Ask shows the verified quotation first, open, instead of a
 * paraphrase with the quote folded away below it. Pure, so the client and the tests share it.
 */
const VERBATIM = /\b(quote|quotes|quoting|quotation|quotations|verbatim|word[\s-]for[\s-]word|exact(?:ly)?\s+(?:wording|words|text|language|says?|said)|precise\s+(?:wording|words|language)|read\s+me\s+(?:the|section|article))\b/i;

export function wantsVerbatim(question: string | null | undefined): boolean {
  return VERBATIM.test(String(question ?? ''));
}

export const VERBATIM_PROMPT_RULE = 'If the person asks for a quote, the exact wording, verbatim text or word for word: the FIRST citation must be the exact words they asked for (the whole sentence or clause, not shortened), and the headline names where it comes from ("Section 6.11 of the bylaws says:") instead of paraphrasing it. The quotation is shown to them first, so don\'t restate it in "why". If they ask for a quote AND ask something else in the same message, the FIRST citation is still the quote they asked for (even when it comes from a board packet paper), and the headline answers the other question directly.';

/* ---------- which citation is the one they asked for ---------- */

const SUBJECT_STOP = new Set(['quote', 'quotes', 'quoting', 'quotation', 'exact', 'exactly', 'verbatim', 'word', 'words', 'wording', 'text', 'language', 'precise', 'please', 'give', 'show', 'tell', 'read', 'what', 'which', 'that', 'this', 'from', 'with', 'about', 'says', 'said', 'does', 'have', 'there', 'their', 'they', 'into', 'section', 'article']);
const stems = (t: string) => (t.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !SUBJECT_STOP.has(w)).map((w) => w.slice(0, 5));

/**
 * Review 9: what the person asked to have quoted, as word stems from the sentence that asks for the quote
 * ("Quote the exact funding plan instruction for early payment. Has the board awarded the contract yet?" gives
 * fundi, plan, instr, early, payme). The other question in the message doesn't count.
 */
export function quoteSubject(question: string | null | undefined): string[] {
  const q = String(question ?? '');
  const sentence = q.split(/[.?!]\s+/).find((x) => VERBATIM.test(x)) ?? '';
  return Array.from(new Set(stems(sentence)));
}

/**
 * The citation that best matches what they asked to have quoted (its words and its source label), or null when
 * nothing matches. Ties keep the model's order. Business and packet sources count: a funding plan's instruction
 * lives in a board packet paper.
 */
export function requestedQuote<C extends { quote: string; label?: string }>(question: string | null | undefined, cites: C[]): C | null {
  const subject = quoteSubject(question);
  if (!subject.length || !wantsVerbatim(question)) return null;
  let best: C | null = null, bestScore = 0;
  for (const c of cites) {
    const have = new Set(stems(`${c.quote} ${c.label ?? ''}`));
    const score = subject.filter((w) => have.has(w)).length;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

/* ---------- answer shaping: what leads, and what is dropped ---------- */

export type AskCite = { source_id: string; quote: string; label?: string; kind?: string; href?: string };

/** Sources Ask never reads. Asking for one gets the restriction first, never a quote from some other record. */
export type Unavailable = { what: string; headline: string; why: string; offer: string };

const DRAFT_MINUTES = /\b(?:draft|unapproved)\s+(?:of\s+the\s+)?minutes\b|\bminutes\b[^.?!]{0,40}\b(?:in\s+)?draft\b|\bthe\s+draft\b[^.?!]{0,40}\bminutes\b/i;
const DRAFT_FINANCE = /\b(?:draft|unapproved|preliminary)\s+(?:financials?|financial\s+statements?|statements?|brief)\b/i;
/** Asking for the content (what it says, a figure, a quote), not about its status ("when will the draft minutes be approved?"). */
const ASKS_CONTENT = /\baccording\s+to\b|\bsays?\b|\bshows?\b|\bwhat\b|\bhow\b|\bquote\b|\bonly\s+the\s+draft\b|\bin\s+the\s+draft\b/i;
const MONEY = /\$|\bbudget|\bover\s+plan|\bplan\b|\bvariance|\bcosts?\b|\bspen[dt]|\brepairs?\b|\brevenue|\bexpenses?\b|\bsurplus|\bdeficit/i;

/** Did the question ask for the contents of a source Ask can't read (draft minutes, unapproved financials)? */
export function unavailableSource(question: string | null | undefined): Unavailable | null {
  const q = String(question ?? '');
  if (!ASKS_CONTENT.test(q) && !wantsVerbatim(q)) return null;
  if (DRAFT_MINUTES.test(q)) {
    const offer = MONEY.test(q) ? 'I can check the approved financial statement for that figure instead, if you ask about it separately.' : 'I can check the approved minutes and the decision log instead, if you ask about them separately.';
    return { what: 'draft minutes', headline: 'Draft minutes are unavailable to Ask.', why: 'Ask reads only minutes the board has approved, so it can’t quote a draft or say what it contains. Directors and the secretary can read the draft under Meetings.', offer };
  }
  if (DRAFT_FINANCE.test(q)) {
    return { what: 'unapproved financials', headline: 'Unapproved financial statements are unavailable to Ask.', why: 'Ask reads only financial statements the treasurer has approved, so it can’t quote a draft or say what it contains.', offer: 'I can check the latest approved financial statement instead, if you ask about it separately.' };
  }
  return null;
}

/** An introduction that only points at a quotation ("The Treasurer’s funding plan … says:"), with nothing of its own. */
export function isQuoteIntro(text: string | null | undefined): boolean {
  const t = String(text ?? '').trim();
  if (!t) return false;
  return /:\s*$/.test(t) || /\b(?:says|reads|states|provides|is worded|wording is|reads? as follows)\s*\.?$/i.test(t);
}

export type ShapedAnswer = {
  /** Quotations shown first, open, because the person asked for the exact words. */
  lead: AskCite[];
  /** Every other citation, folded away under "supporting records". */
  rest: AskCite[];
  headline: string; why: string; detail: string; next: string;
  status: string;
  unavailable: Unavailable | null;
};

/**
 * What the answer leads with:
 *  - asked for a source Ask can't read: the restriction leads, no quotation from another record is
 *    featured, and the other record is offered separately;
 *  - asked for the exact words: the quotation leads, and a headline that only introduced it
 *    ("… says:") is dropped instead of dangling under the quote; "why" moves up to be the answer.
 */
export function shapeAnswer(question: string | null | undefined, a: { headline?: string; why?: string; detail?: string; next_step?: string; status: string; citations?: AskCite[] }): ShapedAnswer {
  const cites = a.citations ?? [];
  let headline = String(a.headline ?? '').trim(), why = String(a.why ?? '').trim(), detail = String(a.detail ?? '').trim();
  let next = String(a.next_step ?? '').replace(/^next step:\s*/i, '').trim();
  const un = unavailableSource(question);
  if (un) {
    return { lead: [], rest: [], headline: un.headline, why: un.why, detail: '', next: un.offer, status: 'not_found', unavailable: un };
  }
  const verbatim = wantsVerbatim(question) && cites.length > 0;
  // The quotation they asked for leads, then the answer (review 9: "quote X; has Y happened?" led with Y's record).
  const asked = verbatim ? requestedQuote(question, cites) : null;
  const primary = asked ? [asked] : verbatim ? cites.filter((c) => c.kind !== 'business' && c.kind !== 'packet').slice(0, 2) : [];
  const lead = primary.length ? primary : verbatim ? cites.slice(0, 1) : [];
  const rest = cites.filter((c) => !lead.includes(c));
  if (lead.length && isQuoteIntro(headline)) {
    headline = '';
    if (isQuoteIntro(why)) why = '';
    if (why) { headline = why; why = ''; }
  }
  return { lead, rest, headline, why, detail, next, status: a.status, unavailable: null };
}
