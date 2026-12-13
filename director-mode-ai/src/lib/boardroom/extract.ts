import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { pdfRows, toRefCsv, xlsxRows } from './finImport';

/**
 * Turn an uploaded file into the text Boardroom works from (12/10/26: a GM has the bylaws as a PDF or
 * Word file and the month's statements as Excel or PDF, never as pasted text or CSV).
 *
 *   bylaws:     .pdf (text layer) · .docx · .txt/.md        → verbatim text, headings on their own lines
 *   financials: .xlsx · .csv · .pdf (text layer, then Claude) → CSV the importer understands
 *
 * Bylaws are never re-typed by an AI: Boardroom quotes them word for word, so only the file's own text
 * is used. A scanned PDF (no text layer) is refused with a plain explanation.
 */

/** 'document': any other text document (past minutes, a reserve study), read like the bylaws: the file's own text, never an AI. */
export type Purpose = 'bylaws' | 'financials' | 'document';
export const AI_IMPORT_OFF = 'This PDF’s layout can’t be read line by line, and reading it would need Boardroom’s AI, which your club has turned off (Records only). Upload the Excel (.xlsx) or CSV export of the statement instead: those are read without AI.';
export const MAX_BYTES = 4.4 * 1024 * 1024; // Vercel's request-body limit is 4.5 MB

const ext = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '');

/**
 * `allowAi: false` for a club on "Records only" (aiPolicy.ts): every path here reads the file's own text except a
 * financial PDF whose layout can't be read line by line, which is refused instead of being sent to an AI.
 */
export async function extractFile(name: string, buf: Buffer, purpose: Purpose, opts: { allowAi?: boolean } = {}): Promise<{ text: string; note?: string }> {
  if (buf.length > MAX_BYTES) throw new Error('That file is over 4 MB. In Word or Acrobat, save a smaller PDF (File → Save As → Reduce size), or upload the Word file.');
  const e = ext(name);
  if (e === 'doc' || e === 'xls') throw new Error(`Older .${e} files can’t be read. In Word or Excel choose File → Save As → .${e}x, then upload that.`);

  if (e === 'txt' || e === 'md' || e === 'csv') return { text: buf.toString('utf8').replace(/^﻿/, '') };

  if (e === 'docx') {
    if (purpose === 'financials') throw new Error('For financials, upload the Excel (.xlsx), CSV or PDF version of the statement.');
    const mammoth = await import('mammoth');
    const r = await mammoth.extractRawText({ buffer: buf });
    return { text: tidy(r.value) };
  }

  if (e === 'xlsx') {
    if (purpose !== 'financials') throw new Error(purpose === 'bylaws' ? 'For bylaws, upload the PDF or Word file.' : 'Upload the PDF or Word version of this document.');
    // Sheet and row references travel with the text, so every imported line can be traced back.
    return { text: toRefCsv(await xlsxRows(buf)) };
  }

  if (e === 'pdf') {
    if (purpose === 'financials') {
      // Read the statement's own text layer first: no AI, and each line keeps its page and line number.
      const rows = await pdfRows(buf);
      if (rows.filter((r) => r.cells.slice(1).some((c) => /\d/.test(c))).length >= 3) return { text: toRefCsv(rows), note: 'Read from the PDF’s text. Check the import check (totals tied back to the statement) before you rely on it.' };
    }
    const text = await pdfText(buf);
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words < 80) {
      throw new Error('This PDF looks like a scan (a picture of the pages, with no text in it). Upload the Word version, or ask whoever has the original to export it as a PDF from Word.');
    }
    if (purpose !== 'financials') return { text: reflow(tidy(text)) };
    if (opts.allowAi === false) throw new Error(AI_IMPORT_OFF);
    return { text: await statementToCsv(text), note: 'This PDF’s layout couldn’t be read line by line, so AI read it. Line references point to the AI’s reading, not the PDF page: check the numbers and the totals against your statement before you import, or upload the Excel version.' };
  }

  throw new Error('Upload a PDF, Word (.docx), Excel (.xlsx) or CSV file.');
}

/** PDF text with line breaks kept, so headings stay on their own lines. */
async function pdfText(buf: Buffer): Promise<string> {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    let line = '', out = '';
    let lastY: number | null = null;
    for (const it of tc.items as any[]) {
      if (typeof it.str !== 'string') continue;
      const y = Math.round(it.transform?.[5] ?? 0);
      if (lastY !== null && Math.abs(y - lastY) > 2 && line) { out += line.trimEnd() + '\n'; line = ''; }
      line += it.str;
      if (it.hasEOL) { out += line.trimEnd() + '\n'; line = ''; lastY = null; continue; }
      lastY = y;
    }
    if (line) out += line.trimEnd() + '\n';
    pages.push(dropPageFurniture(out));
  }
  return pages.join('\n');
}

/** Page numbers and repeated running headers/footers out; hyphenation across lines joined. */
function dropPageFurniture(page: string): string {
  return page.split('\n').filter((l) => !/^\s*(page\s*)?\d{1,3}(\s*(of|\/)\s*\d{1,3})?\s*$/i.test(l)).join('\n');
}

function tidy(t: string): string {
  return t.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/(\w)-\n(\w)/g, '$1$2').trim();
}

/**
 * PDF text breaks every paragraph at the printed line end, and Word list numbers come out on their
 * own lines ("1." then "Principal Office"). Rejoin wrapped lines so each paragraph is one line and each
 * heading stands alone, which is what the section splitter expects (the same shape as a Word export).
 */
export function reflow(text: string): string {
  const lines = text.split('\n');
  const lens = lines.map((l) => l.trim().length).filter((n) => n > 20).sort((a, b) => a - b);
  const full = lens.length ? lens[Math.floor(lens.length * 0.9)] : 100;
  const out: string[] = [];
  let para = '';
  const push = () => { if (para) { out.push(para); para = ''; } };
  for (let i = 0; i < lines.length; i++) {
    let t = lines[i].trim();
    if (!t) { push(); out.push(''); continue; }
    if (/^(\d{1,2}|[ivxIVX]{1,4}|[a-zA-Z])[.)]$/.test(t)) continue;           // a list number alone on its line
    const numbered = /^(\d{1,2}|[a-z])[.)]\s+(?=[A-Z])/.exec(t);              // "1. Purposes." → "Purposes."
    if (numbered && t.length - numbered[0].length <= 70) t = t.slice(numbered[0].length);
    para = para ? `${para} ${t}` : t;
    // A line that runs (nearly) the full width and doesn't end a sentence was wrapped: keep joining.
    const wrapped = t.length >= full * 0.8 && !/[.:;!?]["”’)]?$/.test(t);
    const midSentence = /[,;]$|\b(and|or|of|the|to|a|an|by|for|in|on|with|under|such)$/i.test(t) && t.length >= full * 0.5;
    if (!(wrapped || midSentence)) push();
  }
  push();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A financial statement read out of PDF text into Account,Actual,Budget,Prior Year CSV. */
async function statementToCsv(text: string): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY ?? process.env.AI_API_KEY;
  if (!key) throw new Error('Reading PDF statements isn’t available right now. Upload the Excel or CSV export instead.');
  const client = new Anthropic({ apiKey: key });
  const res = await client.messages.create({
    model: process.env.AI_MODEL_BOARDROOM ?? 'claude-sonnet-5-5',
    max_tokens: 16000,
    system: 'You convert a private club’s financial statement (text pulled from a PDF) into CSV. Output ONLY CSV, no commentary, no code fences. Header row exactly: Account,Actual,Budget,Prior Year,Statement. One row per account line. Statement is PL for income statement lines and BS for balance sheet lines. Use the period-to-date (or year-to-date if that is the only period) column for Actual. Numbers as plain digits with a leading minus for negatives (parentheses mean negative), no $ or commas. Leave Budget or Prior Year empty if the statement has no such column. Skip headings. Keep subtotal and total rows exactly as printed (their names start with Total) so the importer can tie them back to the lines. Copy account names exactly as written. Never invent a number.',
    messages: [{ role: 'user', content: text.slice(0, 120_000) }],
  });
  const csv = res.content.map((b: any) => (b.type === 'text' ? b.text : '')).join('').replace(/^```[a-z]*\n?|```$/gm, '').trim();
  if (!/^Account,Actual/i.test(csv)) throw new Error('Couldn’t read the statement from that PDF. Upload the Excel or CSV export instead.');
  return csv;
}
