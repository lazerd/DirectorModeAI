'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

export function RuleVerify({ id }: { id: string }) {
  const { run, busy } = useAct();
  return <button disabled={!!busy} onClick={() => run('rule_verify', { id })} className="mt-2 text-xs font-semibold text-[#7A5C2E]">I checked the quote: mark verified</button>;
}

export function RulesExtract({ versionId }: { versionId: string }) {
  const { run, busy, error } = useAct();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="text-right">
      <Button kind="brass" busy={!!busy} onClick={async () => { const r = await run('rules_extract', { version_id: versionId }); if (r) setMsg(`${r.found} rules found${r.dropped ? `, ${r.dropped} dropped (quote didn’t match)` : ''}.`); }}>Find rules with AI</Button>
      {msg && <p className="mt-1 text-xs text-[#2F5D45]">{msg}</p>}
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
      {saved && <span className="ml-2 text-xs text-[#2F5D45]">Filed.</span>}
      <ErrorLine error={error} />
    </div>
  );
}

export function DocUpload({ docs }: { docs: { id: string; title: string }[] }) {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ document_id: docs[0]?.id ?? '', kind: 'bylaws', title: '', version_label: '', adopted_date: '', effective_from: '', text: '' });
  const [msg, setMsg] = useState<string | null>(null);
  async function onFile(file: File) {
    if (!/\.(txt|md)$/i.test(file.name)) { setMsg('Paste the text, or upload a .txt file. (Save a Word or PDF file as plain text first.)'); return; }
    setF((x) => ({ ...x, text: '' })); const t = await file.text(); setF((x) => ({ ...x, text: t }));
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Document"><select className={inputCls} value={f.document_id} onChange={(e) => setF({ ...f, document_id: e.target.value })}>{docs.map((d) => <option key={d.id} value={d.id}>{d.title}: new version</option>)}<option value="">A new document</option></select></Field>
        {!f.document_id && <Field label="Kind"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="bylaws">Bylaws</option><option value="articles">Articles</option><option value="policy">Board policy</option><option value="rules">Club rules</option></select></Field>}
        {!f.document_id && <Field label="Title"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>}
        <Field label="Version name"><input className={inputCls} value={f.version_label} onChange={(e) => setF({ ...f, version_label: e.target.value })} placeholder="Amended 2027-03-12" /></Field>
        <Field label="Adopted"><input type="date" className={inputCls} value={f.adopted_date} onChange={(e) => setF({ ...f, adopted_date: e.target.value })} /></Field>
        <Field label="Takes effect"><input type="date" className={inputCls} value={f.effective_from} onChange={(e) => setF({ ...f, effective_from: e.target.value })} /></Field>
      </div>
      <Field label="Text" hint="Each heading on its own line. The previous version is kept and stays searchable by date."><textarea rows={5} className={`${inputCls} font-mono text-xs`} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
      <input type="file" accept=".txt,.md" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} className="text-xs" />
      <Button busy={!!busy} disabled={f.text.length < 200} onClick={async () => { const r = await run('doc_upload', f); if (r) setMsg(`Saved: ${r.sections} sections.`); }}>Upload version</Button>
      {msg && <p className="text-xs text-[#5C5A55]">{msg}</p>}
      <ErrorLine error={error} />
    </div>
  );
}
