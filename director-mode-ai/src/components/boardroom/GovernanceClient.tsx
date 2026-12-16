'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

export function RuleVerify({ id }: { id: string }) {
  const { run, busy } = useAct();
  return <Button kind="link" busy={!!busy} onClick={() => run('rule_verify', { id })} className="mt-1 text-sm">I checked the quote: mark verified</Button>;
}

export function RulesExtract({ versionId }: { versionId: string }) {
  const { run, busy, error } = useAct();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="text-right">
      <Button kind="secondary" busy={!!busy} onClick={async () => { const r = await run('rules_extract', { version_id: versionId }); if (r) setMsg(`${r.found} rules found${r.dropped ? `, ${r.dropped} dropped (quote didn’t match)` : ''}.`); }}>Find rules with AI</Button>
      {msg && <p className="mt-1 text-[13px] text-[#2F5D45]">{msg}</p>}
      <ErrorLine error={error} />
    </div>
  );
}

export function ConflictForm({ current }: { current: string }) {
  const { run, busy, error } = useAct();
  const [t, setT] = useState(current);
  const [saved, setSaved] = useState(false);
  return (
    <div className="space-y-2">
      <Field label="Your disclosure" hint="Businesses, family or financial ties with the club or its vendors. Write “None” if none."><textarea rows={3} className={inputCls} value={t} onChange={(e) => setT(e.target.value)} /></Field>
      <Button busy={!!busy} disabled={!t.trim()} onClick={async () => { if (await run('conflict_disclose', { disclosure: t })) setSaved(true); }}>{current ? 'Update disclosure' : 'File disclosure'}</Button>
      {saved && <span className="ml-2 text-[13px] text-[#2F5D45]">Filed.</span>}
      <ErrorLine error={error} />
    </div>
  );
}

export function DocUpload({ docs, aiOn = true }: { docs: { id: string; title: string }[]; aiOn?: boolean }) {
  const { run, busy, error } = useAct();
  // "Keep out of AI" (boardroom_023): the file is read without AI and the document is never given to any AI.
  const [keepOut, setKeepOut] = useState(false);
  const [f, setF] = useState({ document_id: docs[0]?.id ?? '', kind: 'bylaws', title: docs.length ? '' : 'Bylaws', version_label: '', adopted_date: '', effective_from: '', text: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  async function onFile(file: File) {
    setMsg(null);
    if (file.size > 4.4 * 1024 * 1024) { setMsg('That file is over 4 MB. Save a smaller PDF, or upload the Word or Excel version.'); return; }
    setReading(file.name);
    try {
      const fd = new FormData(); fd.append('file', file); fd.append('purpose', 'bylaws'); if (keepOut) fd.append('ai_excluded', '1');
      const r = await fetch('/api/boardroom/extract', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(j.error ?? 'Couldn’t read that file.'); return; }
      setF((x) => ({ ...x, text: j.text }));
      setMsg(`Read ${file.name}. Check the text below looks right, then save.`);
    } finally { setReading(null); }
  }
  async function save() {
    // "Takes effect" defaults to today on the person's own calendar, not the server's (UTC is tomorrow by evening).
    const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    // Keep out of AI applies to a new document; a new version of an existing document follows that document's setting.
    const r = await run<any>('doc_upload', { ...f, effective_from: f.effective_from || today, ai_excluded: keepOut && !f.document_id }, { refresh: false });
    if (!r) return;
    if (!aiOn || (keepOut && !f.document_id)) {
      setMsg(`Saved ${r.sections} sections. ${aiOn ? 'This document is kept out of AI, so' : 'Boardroom’s AI is off for your club, so'} the voting and approval rules aren’t pulled out of it automatically.`);
      setF((y) => ({ ...y, text: '' }));
      return;
    }
    setMsg(`Saved: ${r.sections} sections. Now finding the voting and approval rules in it (about a minute)…`);
    const x = await run<any>('rules_extract', { version_id: r.version_id });
    setMsg(x ? `Saved ${r.sections} sections and found ${x.found} rules for the secretary to check below.` : `Saved ${r.sections} sections.`);
    setF((y) => ({ ...y, text: '' }));
  }
  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#D9D1C2] bg-[#FBF9F5] px-4 py-8 text-center hover:border-[#B08D57]">
        <span className="font-semibold">{reading ? `Reading ${reading}…` : 'Choose the bylaws file'}</span>
        <span className="text-[13px] text-[#6B675F]">PDF or Word (.docx). Or paste the text below.</span>
        <input type="file" accept=".pdf,.docx,.txt,.md" className="hidden" disabled={!!reading} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) onFile(x); }} />
      </label>
      {msg && <p className="text-sm text-[#5C5A55]">{msg}</p>}
      <Field label="Text" hint="Each heading on its own line. Earlier versions are kept and stay searchable by date."><textarea rows={f.text ? 10 : 4} className={`${inputCls} font-mono text-[13px]`} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
      <button type="button" aria-expanded={details} onClick={() => setDetails((v) => !v)} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#7A5C2E] hover:underline">{details ? 'Hide details' : 'Details (optional): which document, version, dates'}</button>
      {details && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Document"><select className={inputCls} value={f.document_id} onChange={(e) => setF({ ...f, document_id: e.target.value })}>{docs.map((d) => <option key={d.id} value={d.id}>{d.title}: new version</option>)}<option value="">A new document</option></select></Field>
          {!f.document_id && <Field label="Kind"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="bylaws">Bylaws</option><option value="articles">Articles</option><option value="policy">Board policy</option><option value="rules">Club rules</option></select></Field>}
          {!f.document_id && <Field label="Title"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>}
          <Field label="Version name"><input className={inputCls} value={f.version_label} onChange={(e) => setF({ ...f, version_label: e.target.value })} placeholder="Amended 2027-03-12" /></Field>
          <Field label="Adopted"><input type="date" className={inputCls} value={f.adopted_date} onChange={(e) => setF({ ...f, adopted_date: e.target.value })} /></Field>
          <Field label="Takes effect"><input type="date" className={inputCls} value={f.effective_from} onChange={(e) => setF({ ...f, effective_from: e.target.value })} /></Field>
        </div>
      )}
      {!f.document_id && (
        <label className="flex min-h-[44px] items-start gap-2 text-[14px] text-[#3A3833]">
          <input type="checkbox" className="mt-1" checked={keepOut} onChange={(e) => setKeepOut(e.target.checked)} />
          <span><b>Keep this document out of AI.</b> No AI will read it: not Ask the Club, not Boardroom’s drafting tools, not a director’s own ChatGPT or Claude. People on the board can still read it here.</span>
        </label>
      )}
      <Button busy={!!busy} disabled={f.text.length < 200 || !!reading} onClick={save}>Save</Button>
      <ErrorLine error={error} />
    </div>
  );
}
