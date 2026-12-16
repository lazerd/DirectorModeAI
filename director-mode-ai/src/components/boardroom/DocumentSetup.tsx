'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { act, Badge, Button, btnCls, inputCls, linkCls } from './ui';
import { cannotUpload, minutesDate, monthPeriod, titleFromFile, type BoxKey, type BoxStatus, type DocTargets } from '@/lib/boardroom/documentChecklist';

/**
 * The boxes of the guided document upload. Each upload goes through the same steps as the Governance and
 * Financials screens (extract route, then doc_upload / rules_extract, fin_import / brief_build), plus
 * minutes_archive and reference_upload. The server checks every permission; this only explains them.
 * After each upload the page reloads its statuses from the records and the next unfinished box opens.
 */

type Props = {
  boxes: BoxStatus[];
  nextKey: BoxKey | null;
  can: { governing: boolean; financial: boolean };
  uploadsOff: string | null;
  askOn: boolean;
  targets: DocTargets;
  defaultMonth: string;
};
type Note = { warn?: boolean; text: ReactNode };
type Period = { label: string; period_start: string; period_end: string };
type FinMode = 'pl' | 'bs' | 'packet';
type FinJob = { mode: FinMode; file: string; csv: string; note?: string; period: Period };
type Pending = FinJob & { dup: { label: string; revision: number; status: string; replaces?: boolean } };
type MinuteFile = { name: string; text: string; date: string } | { name: string; error: string };

const MAX_BYTES = 4.4 * 1024 * 1024;
const DOC_ACCEPT = '.pdf,.docx,.txt,.md';
const FIN_ACCEPT = '.xlsx,.csv,.pdf,.txt';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/** A file's text, through the extract route (the same one the Governance and Financials screens use). */
async function readFile(file: File, purpose: 'bylaws' | 'financials' | 'minutes' | 'reserve', keepOut = false): Promise<{ text: string; note?: string }> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 4 MB. Save a smaller PDF, or upload the Word or Excel version.');
  const fd = new FormData();
  fd.append('file', file);
  fd.append('purpose', purpose);
  // "Keep out of AI": the server reads the file without AI (boardroom_023).
  if (keepOut) fd.append('ai_excluded', '1');
  const r = await fetch('/api/boardroom/extract', { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'Couldn’t read that file.');
  return { text: j.text, note: j.note };
}

const govLink = <Link href="/boardroom/app/governance" className={linkCls}>Governance page</Link>;
const finLink = <Link href="/boardroom/app/financials" className={linkCls}>Financials page</Link>;

export function DocumentSetup(p: Props) {
  const router = useRouter();
  const [openKey, setOpenKey] = useState<BoxKey | null | 'auto'>('auto');
  const [working, setWorking] = useState<{ key: BoxKey; text: string } | null>(null);
  const [notes, setNotes] = useState<Partial<Record<BoxKey, Note[]>>>({});
  const [errors, setErrors] = useState<Partial<Record<BoxKey, string>>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  // One box for the whole page: files uploaded while it's ticked are read without AI and kept out of every AI.
  const [keepOut, setKeepOut] = useState(false);
  const [month, setMonth] = useState(p.defaultMonth);
  const [packet, setPacket] = useState(false);
  const [policyKind, setPolicyKind] = useState<'policy' | 'rules'>('policy');
  const [minutes, setMinutes] = useState<MinuteFile[] | null>(null);
  const open = openKey === 'auto' ? p.nextKey : openKey;

  /** Record what happened; on success reload the statuses and move to the next unfinished box. */
  function finish(key: BoxKey, lines: Note[], advance = true) {
    setNotes((n) => ({ ...n, [key]: lines }));
    if (advance) { setOpenKey('auto'); router.refresh(); }
  }
  async function run(key: BoxKey, fn: () => Promise<void>) {
    if (working) return;
    setErrors((e) => ({ ...e, [key]: undefined }));
    setNotes((n) => ({ ...n, [key]: undefined }));
    try { await fn(); } catch (e) { setErrors((x) => ({ ...x, [key]: message(e) })); } finally { setWorking(null); }
  }

  /* ---------- bylaws and articles: one file, a new version of the existing document ---------- */
  const uploadDoc = (key: 'bylaws' | 'articles', file: File) => run(key, async () => {
    setWorking({ key, text: `Reading ${file.name}…` });
    const { text } = await readFile(file, 'bylaws', keepOut);
    setWorking({ key, text: 'Saving…' });
    const r = await act<{ sections: number; version_id: string }>('doc_upload', {
      document_id: (key === 'bylaws' ? p.targets.bylawsId : p.targets.articlesId) ?? '', kind: key, title: key === 'bylaws' ? 'Bylaws' : 'Articles of incorporation',
      version_label: '', adopted_date: '', effective_from: localToday(), text, source_file: file.name, ai_excluded: keepOut,
    });
    const lines: Note[] = [{ text: `Saved ${file.name}: ${plural(r.sections, 'section')}.` }];
    if (key === 'bylaws' && keepOut) lines.push({ text: 'Kept out of AI, so the voting and approval rules weren’t pulled out automatically. The secretary can enter them by hand.' });
    else if (key === 'bylaws' && !p.askOn) lines.push({ text: 'Boardroom’s AI is off for your club, so the voting and approval rules weren’t pulled out automatically. The secretary can enter them by hand.' });
    else if (key === 'bylaws') {
      setWorking({ key, text: 'Finding the voting and approval rules. This takes about a minute…' });
      const x = await act<{ found: number }>('rules_extract', { version_id: r.version_id }).catch(() => null);
      lines.push(x
        ? { text: <>Found {plural(x.found, 'voting and approval rule')} for the secretary to check on the {govLink}.</> }
        : { warn: true, text: <>The voting and approval rules weren’t found this time. The secretary can try again on the {govLink}.</> });
    }
    finish(key, lines);
  });

  /* ---------- policies and rules: several files, each its own document ---------- */
  const uploadPolicies = (files: File[]) => run('policies', async () => {
    const lines: Note[] = [];
    for (const [i, file] of files.entries()) {
      setWorking({ key: 'policies', text: `Reading ${file.name} (${i + 1} of ${files.length})…` });
      try {
        const { text } = await readFile(file, 'bylaws', keepOut);
        const title = titleFromFile(file.name);
        const existing = p.targets.policies.find((d) => d.title.toLowerCase() === title.toLowerCase());
        const r = await act<{ sections: number }>('doc_upload', { document_id: existing?.id ?? '', kind: policyKind, title, version_label: '', adopted_date: '', effective_from: localToday(), text, source_file: file.name, ai_excluded: keepOut });
        lines.push({ text: `${existing ? 'Saved a new version of' : 'Saved'} ${title}: ${plural(r.sections, 'section')}.` });
      } catch (e) {
        lines.push({ warn: true, text: `Needs a look: ${file.name}. ${message(e)}` });
      }
    }
    finish('policies', lines, lines.some((l) => !l.warn));
  });

  /* ---------- statements: income statement, balance sheet, or the full packet ---------- */
  function finLines(x: FinJob, r: any): Note[] {
    const st = r.statements ?? { pl: 0, bs: 0 };
    const found = [st.pl ? `the income statement (${plural(st.pl, 'line')})` : '', st.bs ? `the balance sheet (${plural(st.bs, 'line')})` : ''].filter(Boolean).join(' and ');
    const lines: Note[] = [{ text: `Imported ${x.period.label} from ${x.file}: ${found}.` }];
    if (x.mode !== 'bs' && st.pl && st.bs) lines.push({ text: 'The balance sheet was in the same file, so that box is done too.' });
    if (x.mode !== 'bs' && st.pl && !st.bs) lines.push({ text: x.mode === 'packet' ? 'Boardroom didn’t find a balance sheet in this packet. Upload it in the balance sheet box.' : 'There was no balance sheet in this file. Upload it in the next box.' });
    if (x.mode !== 'bs' && !st.pl && st.bs) lines.push({ warn: true, text: 'This file had only balance sheet figures, so it counts for the balance sheet box. The income statement is still needed.' });
    if (r.untied) lines.push({ warn: true, text: <>{plural(r.untied, 'total')} in the file {r.untied === 1 ? 'doesn’t' : 'don’t'} match the lines above {r.untied === 1 ? 'it' : 'them'}. Check the import on the {finLink}.</> });
    if (r.flagged) lines.push({ text: `${plural(r.flagged, 'line')} flagged for the treasurer to look at.` });
    if (r.revised) lines.push({ text: `This replaced the earlier figures as revision ${r.revision}. The brief went back to the treasurer for approval.` });
    if (x.note) lines.push({ text: x.note });
    return lines;
  }
  async function importFin(x: FinJob, revise: boolean) {
    const key: BoxKey = x.mode === 'bs' ? 'bs' : 'pl';
    setWorking({ key, text: 'Importing the figures…' });
    const r = await act<any>('fin_import', { label: x.period.label, period_start: x.period.period_start, period_end: x.period.period_end, statement: 'auto', ...(x.mode === 'bs' ? { expect: 'bs' } : {}), csv: x.csv, source_note: x.file, keep_other: true, revise });
    if (r.duplicate) { setPending({ ...x, dup: r.duplicate }); return; }
    setPending(null);
    setWorking({ key, text: 'Building the treasurer’s brief…' });
    await act('brief_build', { period_id: r.period_id }).catch(() => null);
    finish(key, finLines(x, r));
  }
  function uploadFin(mode: FinMode, file: File) {
    const key: BoxKey = mode === 'bs' ? 'bs' : 'pl';
    // The balance sheet joins the month already imported, so both statements sit in one period.
    const period = mode === 'bs' && p.targets.period ? p.targets.period : monthPeriod(month);
    if (!period) { setErrors((e) => ({ ...e, [key]: 'Pick the month first.' })); return; }
    setPending(null);
    return run(key, async () => {
      setWorking({ key, text: `Reading ${file.name}…` });
      const { text, note } = await readFile(file, 'financials', keepOut);
      await importFin({ mode, file: file.name, csv: text, note, period }, false);
    });
  }

  /* ---------- past minutes: read every file, check the dates, then save ---------- */
  const readMinutes = (files: File[]) => run('minutes', async () => {
    const out: MinuteFile[] = [];
    for (const [i, file] of files.entries()) {
      setWorking({ key: 'minutes', text: `Reading ${file.name} (${i + 1} of ${files.length})…` });
      try { const { text } = await readFile(file, 'minutes', keepOut); out.push({ name: file.name, text, date: minutesDate(text, file.name) ?? '' }); }
      catch (e) { out.push({ name: file.name, error: message(e) }); }
    }
    setMinutes(out);
  });
  const saveMinutes = () => run('minutes', async () => {
    const ready = (minutes ?? []).filter((m): m is { name: string; text: string; date: string } => 'text' in m);
    let saved = 0, already = 0;
    const lines: Note[] = [];
    for (const [i, m] of ready.entries()) {
      setWorking({ key: 'minutes', text: `Saving ${i + 1} of ${ready.length}…` });
      try { const r = await act<{ duplicate?: boolean }>('minutes_archive', { meeting_date: m.date, text: m.text, source_file: m.name, ai_excluded: keepOut }); if (r.duplicate) already++; else saved++; }
      catch (e) { lines.push({ warn: true, text: `Needs a look: ${m.name}. ${message(e)}` }); }
    }
    for (const m of minutes ?? []) if ('error' in m) lines.push({ warn: true, text: `Not read: ${m.name}. ${m.error}` });
    lines.unshift(...[saved ? { text: `Saved ${plural(saved, 'set')} of minutes.` } : null, already ? { text: `${plural(already, 'file')} ${already === 1 ? 'was' : 'were'} already on file.` } : null].filter(Boolean) as Note[]);
    setMinutes(null);
    finish('minutes', lines, saved > 0);
  });

  /* ---------- reserve study ---------- */
  const uploadReserve = (file: File) => run('reserve', async () => {
    setWorking({ key: 'reserve', text: `Reading ${file.name}…` });
    const { text } = await readFile(file, 'reserve', keepOut);
    setWorking({ key: 'reserve', text: 'Saving…' });
    await act('reference_upload', { kind: 'reserve_study', title: titleFromFile(file.name), text, source_file: file.name, ai_excluded: keepOut });
    finish('reserve', [{ text: `Saved ${file.name}.` }]);
  });

  /* ---------- the box bodies ---------- */
  function control(b: BoxStatus): ReactNode {
    if (p.uploadsOff) return <Notice>{p.uploadsOff}</Notice>;
    if (!p.can[b.group]) return <Notice>{cannotUpload(b)}</Notice>;
    const busy = !!working;
    const job = pending && (pending.mode === 'bs' ? 'bs' : 'pl') === b.key ? pending : null;
    if (job) {
      const approved = job.dup.status === 'approved';
      return (
        <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3 text-[15px]">
          <p className="font-semibold">{job.dup.label} already has figures in Boardroom{approved ? ', and its brief was approved' : ''}.</p>
          <p className="mt-1 text-[#55534E]">{job.dup.replaces ? `Uploading ${job.file} replaces them as revision ${job.dup.revision + 1}.` : `Adding ${job.file} changes an approved month.`} The brief goes back to draft, and the treasurer approves it again before directors see the new figures.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button busy={busy} onClick={() => run(b.key, () => importFin(job, true))}>{job.dup.replaces ? 'Replace them' : 'Add it'}</Button>
            <Button kind="ghost" disabled={busy} onClick={() => setPending(null)}>Cancel</Button>
          </div>
        </div>
      );
    }
    switch (b.key) {
      case 'bylaws':
      case 'articles':
        return <FilePicker id={`file-${b.key}`} label={b.key === 'bylaws' ? 'Choose the bylaws file' : 'Choose the articles file'} accept={DOC_ACCEPT} disabled={busy} onFiles={(fs) => uploadDoc(b.key as 'bylaws' | 'articles', fs[0])} />;
      case 'policies':
        return (
          <div className="space-y-3">
            <fieldset>
              <legend className="mb-1.5 text-sm font-semibold text-[#55534E]">These files are</legend>
              <div className="flex flex-wrap gap-x-5">
                {([['policy', 'Board policies'], ['rules', 'Club rules']] as const).map(([k, l]) => (
                  <label key={k} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-[15px]">
                    <input type="radio" name="policy-kind" value={k} checked={policyKind === k} onChange={() => setPolicyKind(k)} className="h-5 w-5 accent-[#0B1B2B]" />{l}
                  </label>
                ))}
              </div>
            </fieldset>
            <FilePicker id="file-policies" label="Choose files" accept={DOC_ACCEPT} multiple disabled={busy} onFiles={uploadPolicies} />
          </div>
        );
      case 'pl':
        return (
          <div className="space-y-3">
            <label className="block max-w-xs">
              <span className="mb-1.5 block text-sm font-semibold text-[#55534E]">Which month is it for?</span>
              <input type="month" className={inputCls} value={month} onChange={(e) => setMonth(e.target.value)} />
            </label>
            {packet ? (
              <>
                <p className="text-[15px] text-[#55534E]">Upload the complete monthly packet. Boardroom reads the income statement and the balance sheet from it, and ticks off each one it finds.</p>
                <FilePicker id="file-packet" label="Choose the packet file" accept={FIN_ACCEPT} disabled={busy || !month} onFiles={(fs) => uploadFin('packet', fs[0])} />
                <button type="button" onClick={() => setPacket(false)} className={`${linkCls} inline-flex min-h-[44px] items-center text-left text-sm`}>Upload the income statement on its own instead</button>
              </>
            ) : (
              <>
                <FilePicker id="file-pl" label="Choose the income statement file" accept={FIN_ACCEPT} disabled={busy || !month} onFiles={(fs) => uploadFin('pl', fs[0])} />
                <button type="button" onClick={() => setPacket(true)} className={`${linkCls} inline-flex min-h-[44px] items-center text-left text-sm`}>Have one file with everything? Upload the full packet instead</button>
              </>
            )}
          </div>
        );
      case 'bs':
        return (
          <div className="space-y-3">
            {p.targets.period
              ? <p className="text-[15px] text-[#55534E]">For {p.targets.period.label}, the same period as the income statement.</p>
              : (
                <label className="block max-w-xs">
                  <span className="mb-1.5 block text-sm font-semibold text-[#55534E]">Which month is it for?</span>
                  <input type="month" className={inputCls} value={month} onChange={(e) => setMonth(e.target.value)} />
                </label>
              )}
            <FilePicker id="file-bs" label="Choose the balance sheet file" accept={FIN_ACCEPT} disabled={busy || (!p.targets.period && !month)} onFiles={(fs) => uploadFin('bs', fs[0])} />
          </div>
        );
      case 'minutes': {
        if (!minutes) return <FilePicker id="file-minutes" label="Choose minutes files" accept={DOC_ACCEPT} multiple disabled={busy} onFiles={readMinutes} />;
        const ready = minutes.filter((m) => 'text' in m) as { name: string; text: string; date: string }[];
        const missing = ready.some((m) => !m.date);
        return (
          <div className="space-y-3">
            <p className="text-[15px] text-[#55534E]">Check each meeting date, then save.</p>
            <ul className="space-y-3">
              {minutes.map((m, i) => (
                <li key={`${m.name}-${i}`} className="rounded-lg border border-[#EFE9DE] p-3">
                  <p className="text-[15px] font-semibold [overflow-wrap:anywhere]">{m.name}</p>
                  {'error' in m ? <p className="mt-1 text-sm text-[#8A5A00]">Needs a look: {m.error}</p> : (
                    <label className="mt-2 block max-w-xs">
                      <span className="mb-1.5 block text-sm font-semibold text-[#55534E]">Meeting date</span>
                      <input type="date" className={inputCls} value={m.date} max={localToday()} onChange={(e) => setMinutes((xs) => (xs ?? []).map((x, j) => (j === i && 'text' in x ? { ...x, date: e.target.value } : x)))} />
                      {!m.date && <span className="mt-1 block text-[13px] text-[#8A5A00]">No date found in the file. Enter it.</span>}
                    </label>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button busy={busy} disabled={!ready.length || missing} onClick={saveMinutes}>{ready.length ? `Save ${plural(ready.length, 'set')} of minutes` : 'Nothing to save'}</Button>
              <Button kind="ghost" disabled={busy} onClick={() => setMinutes(null)}>Cancel</Button>
            </div>
          </div>
        );
      }
      case 'reserve':
        return <FilePicker id="file-reserve" label="Choose the reserve study file" accept={DOC_ACCEPT} disabled={busy} onFiles={(fs) => uploadReserve(fs[0])} />;
    }
  }

  /** The extra line some boxes need. */
  function boxNote(b: BoxStatus): ReactNode {
    switch (b.key) {
      case 'bs': return 'If the income statement file also had the balance sheet in it, this box is ticked for you.';
      case 'minutes': return 'Upload only minutes the board approved. Each file is saved as the approved minutes of its meeting, and you check each date before saving.';
      case 'reserve': return p.askOn
        ? 'Directors and officers who can see the financials can search it in Ask the Club. It doesn’t fill in the capital plan: components are entered on the Capital & reserves page.'
        : 'It’s kept with the club’s records. Ask the Club can’t search it because Boardroom’s AI is turned off for your club. It doesn’t fill in the capital plan: components are entered on the Capital & reserves page.';
      default: return null;
    }
  }

  return (
    <>
    <label className="mb-3 flex min-h-[44px] items-start gap-2 rounded-xl border border-[#E4DDD0] bg-[#FBF9F5] p-4 text-[14px] text-[#3A3833]">
      <input type="checkbox" className="mt-1" checked={keepOut} onChange={(e) => setKeepOut(e.target.checked)} />
      <span><b>Keep the files I upload now out of AI.</b> While this is ticked, files are read without AI and no AI will ever read them: not Ask the Club, not Boardroom’s drafting tools, not a director’s own ChatGPT or Claude. People on the board can still read them here. You can change this later on each record. Financial statements are the exception: ticking this only stops AI from reading the file at upload. Once imported, the figures follow your club’s AI settings under Security &amp; Access.</span>
    </label>
    <ol className="space-y-3" aria-label="Documents">
      {p.boxes.map((b, i) => {
        const isOpen = open === b.key;
        const w = working?.key === b.key ? working.text : null;
        const just = notes[b.key];
        const err = errors[b.key];
        const again = b.multiple ? 'Add more' : 'Replace';
        return (
          <li key={b.key} id={`box-${b.key}`} className={`scroll-mt-4 rounded-xl border bg-white ${isOpen ? 'border-[#B08D57] shadow-sm' : 'border-[#E4DDD0]'}`}>
            <div className="flex items-start gap-3 p-4 sm:p-5">
              <span aria-hidden className={`mt-1.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ${b.done ? 'bg-[#2F5D45] text-white' : isOpen ? 'bg-[#0B1B2B] text-white' : 'bg-[#F3EFE7] text-[#55534E]'}`}>{b.done ? '✓' : i + 1}</span>
              <div className="min-w-0 flex-1">
                <h2 className="flex flex-wrap items-center gap-x-2">
                  <button type="button" aria-expanded={isOpen} aria-controls={`box-${b.key}-body`} onClick={() => setOpenKey(isOpen ? null : b.key)} className="min-h-[44px] rounded-sm text-left text-[17px] font-semibold text-[#0B1B2B] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B08D57]">
                    <span className="sr-only">{b.done ? 'Done: ' : `Box ${i + 1}: `}</span>{b.name}
                  </button>
                  <Badge tone={b.required ? 'amber' : 'gray'} icon={false}>{b.required ? 'Required' : 'Recommended'}</Badge>
                </h2>
                <div aria-live="polite" className="text-sm [overflow-wrap:anywhere]">
                  {w ? <p className="font-semibold text-[#27486B]">{w}</p>
                    : b.state === 'not_uploaded' ? <p className="text-[#6B675F]">Not uploaded</p>
                    : (() => { const [when, ...file] = (b.uploaded ?? '').split(' · '); return <><p className="text-[#55534E]">{file.length ? `Uploaded ${when}` : `Uploaded: ${when}`}</p>{file.length > 0 && <p className="break-words text-[13px] text-[#6B675F]">{file.join(' · ')}</p>}</>; })()}
                  {!w && b.state === 'needs_look' && <p className="mt-0.5 font-semibold text-[#8A5A00]">Needs a look: {b.needs}</p>}
                </div>
                {just && just.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm [overflow-wrap:anywhere]">
                    {just.map((n, k) => <li key={k} className={n.warn ? 'text-[#8A5A00]' : 'text-[#2F5D45]'}>{n.text}</li>)}
                  </ul>
                )}
              </div>
              {b.done && !isOpen && <Button kind="link" onClick={() => setOpenKey(b.key)} aria-label={`${again}: ${b.name}`} className="shrink-0">{again}</Button>}
            </div>
            {isOpen && (
              <div id={`box-${b.key}-body`} className="border-t border-[#EFE9DE] px-4 pb-5 pt-4 sm:px-5 sm:pl-[64px]">
                <p className="text-[15px] leading-relaxed text-[#0B1B2B]">{b.what}</p>
                <p className="mt-1 text-sm text-[#6B675F]">{b.formats}</p>
                {b.done && b.details.length > 0 && <ul className="mt-3 space-y-1 text-sm text-[#55534E] [overflow-wrap:anywhere]">{b.details.map((d) => <li key={d}>{d}</li>)}</ul>}
                {boxNote(b) && <p className="mt-3 text-sm text-[#55534E]">{boxNote(b)}</p>}
                <div className="mt-4">{control(b)}</div>
                {err && <p role="alert" className="mt-3 rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">Needs a look: {err}</p>}
              </div>
            )}
          </li>
        );
      })}
    </ol>
    </>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-[#F3EFE7] px-3 py-2.5 text-[15px] text-[#55534E]">{children}</p>;
}

/** A file input behind a 44px button. The input stays focusable (sr-only), and its focus ring shows on the button. */
function FilePicker({ id, label, accept, multiple, disabled, onFiles }: { id: string; label: string; accept: string; multiple?: boolean; disabled?: boolean; onFiles: (files: File[]) => void }) {
  return (
    <div>
      <input id={id} type="file" accept={accept} multiple={multiple} disabled={disabled} className="peer sr-only"
        onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (fs.length) onFiles(fs); }} />
      <label htmlFor={id} aria-disabled={disabled || undefined} className={`${btnCls('primary')} w-full cursor-pointer sm:w-auto peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#B08D57] ${disabled ? 'pointer-events-none opacity-50' : ''}`}>{label}</label>
    </div>
  );
}
