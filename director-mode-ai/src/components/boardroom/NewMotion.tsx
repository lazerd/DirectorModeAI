'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { act, Button, Card, ErrorLine, Field, inputCls } from './ui';
import { CATEGORIES, mustBeRestricted } from '@/lib/boardroom/preflight';
import PreflightPanel from './PreflightPanel';
import { disciplineInText, motionSubject, wordingKey, type CategorySource, type ElementAnswer } from '@/lib/boardroom/elements';
import type { BorrowingFacts } from '@/lib/boardroom/borrowing';
import { factBasis } from '@/lib/boardroom/facts';

const METHODS = [
  ['roll_call', 'Vote at a meeting, by name (roll call)'],
  ['counted', 'Vote at a meeting, counted'],
  ['written_consent', 'Written consent, no meeting (every director must consent)'],
  ['secret_ballot', 'Secret ballot at a meeting (elections only)'],
];

export default function NewMotion({ meetings, canRestricted }: { meetings: { id: string; label: string }[]; canRestricted: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const blank = () => ({ title: '', body: '', category: 'general', amount: '', dues_pct: '', method: 'roll_call', meeting_id: meetings[0]?.id ?? '', rationale: '', restricted: false });
  const [f, setF] = useState(blank);
  const [pf, setPf] = useState<any>(null);
  // The AI's classification belongs to the wording it read: it (and its explanation) is dropped as soon as the wording changes.
  const [ai, setAi] = useState<{ for: string; elements: string[]; why: string | null; numbers: Record<string, number> | null } | null>(null);
  const aiFresh = ai && ai.for === wordingKey(f.title, f.body) ? ai : null;
  const hint = aiFresh?.why ?? null;
  // The proposer's answers to the material-element questions (who decides depends on them, not on wording).
  const [answers, setAnswers] = useState<Record<string, ElementAnswer>>({});
  // Each answer is tied to the wording it was given for (the phrases that suggested it, and the text), so an
  // edit that removes that wording drops the answer instead of carrying it over to a different motion.
  const onAnswer = (key: string, answer: 'yes' | 'no' | 'clear', evidence: string, reason?: string) => setAnswers((x) => {
    const n = { ...x };
    if (answer === 'clear') delete n[key];
    else n[key] = { answer, evidence, basis: motionSubject(f.title, f.body), ...(answer === 'no' && reason ? { reason } : {}) };
    return n;
  });
  // The borrowing questions (the bylaws' operating-line exception).
  const [borrowing, setBorrowing] = useState<BorrowingFacts>({});
  // Who chose the kind of action. A kind Classify chose is tied to the wording that triggered it: when that
  // wording is gone the preflight withdraws it and the form puts the earlier kind back (see the effect below).
  const [catSource, setCatSource] = useState<CategorySource>({ by: 'user', category: 'general' });
  const [kindNote, setKindNote] = useState<string | null>(null);
  // Confirmed readings of figures ("Total: 4 × $2,000 = $8,000"), each tied to the wording it was confirmed on.
  // The server keeps one only for that exact wording and records who confirmed it and when.
  const [figures, setFigures] = useState<Record<string, { basis: string }>>({});
  const onFigure = (key: string, answer: 'confirm' | 'clear') => setFigures((x) => {
    const n = { ...x };
    if (answer === 'clear') delete n[key]; else n[key] = { basis: motionSubject(f.title, f.body) };
    return n;
  });
  // Round 8: material facts entered where the wording is open, and the groups confirmed (each for the exact
  // facts shown: the server keeps a confirmation only if its recomputed signature matches).
  const [factValuesAll, setFactValues] = useState<Record<string, Record<string, any>>>({});
  const [factConf, setFactConf] = useState<Record<string, { sig: string }>>({});
  // Round 9: each group of entered values is stamped with the wording it was entered for. Values for other wording
  // are neither shown nor sent (the server drops them too), so nothing entered earlier is carried into new text.
  const basis = factBasis(motionSubject(f.title, f.body));
  const factValues = Object.fromEntries(Object.entries(factValuesAll).filter(([, v]) => v?.for === basis));
  const onFacts = (kind: string, ch: { confirm?: string | null; values?: Record<string, any> }) => {
    if (ch.values !== undefined) setFactValues((x) => { const n = { ...x }; const vals = { ...ch.values! }; delete vals.for; if (Object.keys(vals).length) n[kind] = { ...vals, for: basis }; else delete n[kind]; return n; });
    setFactConf((x) => { const n = { ...x }; if (ch.confirm) n[kind] = { sig: ch.confirm }; else delete n[kind]; return n; });
  };
  /**
   * Round 9: nothing from one proposal carries into the next. Cancel (and opening the form again) clears every
   * field and everything tied to it: the amount, the dues percent, the borrowing answers, the entered facts and
   * their confirmations, the figure confirmations, the element answers, the AI's reading and the chosen kind.
   */
  const resetAll = () => {
    setF(blank()); setPf(null); setAi(null); setAnswers({}); setBorrowing({}); setCatSource({ by: 'user', category: 'general' }); setKindNote(null);
    setFigures({}); setFactValues({}); setFactConf({}); setError(null); setBusy(null);
  };
  const elementBody = { elements: answers, ai_elements: aiFresh?.elements ?? [], ai_for: aiFresh?.for ?? null, ai_numbers: aiFresh?.numbers ?? null, borrowing, category_source: catSource, figures, fact_values: factValues, facts: factConf };
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  // Discipline is restricted the moment it's chosen, before any narrative is typed: checked and locked.
  // Discipline by kind, or by wording ("Suspend member John Doe" under General business): restricted, no AI.
  // Round 10: a Yes or Unsure to "restricting anyone's membership privileges" on the initial screen locks
  // executive session on at once, before any AI call; Classify waits until that question is answered No.
  const screenRestrict = (factValues as any).screen?.restrict as string | undefined;
  const locked = mustBeRestricted(f.category) || disciplineInText(`${f.title}. ${f.body}`) || screenRestrict === 'yes' || screenRestrict === 'unsure';
  const classifyBlocked = screenRestrict !== 'no';
  // Round 9: a new kind starts its checks over. Confirmations were for the old kind's facts; borrowing answers belong
  // to borrowing; a dues percent belongs to a dues change (its field is hidden for other kinds, so it would be sent unseen).
  const setCategory = (c: string) => {
    setCatSource({ by: 'user', category: c }); setKindNote(null); setFactConf({});
    if (c !== 'borrowing') setBorrowing({});
    setF((x) => ({ ...x, category: c, restricted: mustBeRestricted(c) ? true : x.restricted, dues_pct: c === 'dues_change' ? x.dues_pct : '' }));
  };

  useEffect(() => {
    if (!open) return;
    // Recalculated as the proposer types (debounced), not when a field loses focus.
    const t = setTimeout(() => { act('motion_preflight', { ...f, ...elementBody }).then(setPf).catch(() => setPf(null)); }, 350);
    return () => clearTimeout(t);
    // The wording matters too (it suggests material elements), and so do the proposer's answers.
  }, [open, f.category, f.amount, f.dues_pct, f.method, f.title, f.body, JSON.stringify(answers), JSON.stringify(figures), JSON.stringify(factValues), JSON.stringify(factConf), JSON.stringify(borrowing), JSON.stringify(catSource), aiFresh?.for, aiFresh?.elements.join(','), JSON.stringify(aiFresh?.numbers ?? null)]); // eslint-disable-line react-hooks/exhaustive-deps

  // The kind Classify chose no longer has its wording: put back the kind chosen before, and say why.
  useEffect(() => {
    const k = pf?.kind;
    if (!k?.reverted || catSource.by !== 'ai' || k.chosen !== f.category) return;
    setCatSource({ by: catSource.prev_by ?? 'user', category: k.effective });
    setKindNote(k.message ?? null);
    setF((x) => ({ ...x, category: k.effective, restricted: mustBeRestricted(k.effective) ? true : x.restricted }));
  }, [pf]); // eslint-disable-line react-hooks/exhaustive-deps

  async function suggest() {
    if (locked || f.restricted || classifyBlocked) return; // restricted material never goes to the AI
    setBusy('suggest'); setError(null);
    try {
      const r = await act('motion_suggest', { title: f.title, body: f.body, screen_restrict: screenRestrict ?? null });
      // Classify fills empty fields only. A figure the proposer entered is never overwritten. Whether what the AI
      // read disagrees is decided in ONE place, the server's preflight (round 8): a real disagreement shows there
      // as "Needs review" and keeps authority from being confirmed; no separate note here can contradict it.
      // A kind Classify changes is recorded as the AI's, with the wording that triggered it and the kind it replaced.
      const aiKind = CATEGORIES.some(([k]) => k === r.category) ? r.category : f.category;
      if (aiKind !== f.category) { setCatSource({ by: 'ai', category: aiKind, prev: f.category, prev_by: catSource.by, evidence: Array.isArray(r.kind_evidence) ? r.kind_evidence : [], basis: r.basis ?? motionSubject(f.title, f.body) }); setKindNote(null); }
      setF((x) => { const category = CATEGORIES.some(([k]) => k === r.category) ? r.category : x.category; return { ...x, category, restricted: mustBeRestricted(category) ? true : x.restricted, amount: r.amount_dollars != null && !x.amount.trim() ? String(r.amount_dollars) : x.amount, dues_pct: r.dues_pct != null && !x.dues_pct.trim() ? String(r.dues_pct) : x.dues_pct }; });
      setAi({ for: r.for ?? wordingKey(f.title, f.body), elements: Array.isArray(r.elements) ? r.elements : [], why: r.why || null, numbers: r.ai_numbers ?? null });
    } catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  async function save() {
    setBusy('save'); setError(null);
    try {
      const r = await act('motion_create', { ...f, ...elementBody, restricted: f.restricted || locked });
      router.push(`/boardroom/app/motions/${r.id}`);
    } catch (e: any) { setError(e.message); setBusy(null); }
  }

  if (!open) return <Button onClick={() => { resetAll(); setOpen(true); }}>+ Propose a motion</Button>;
  return (
    <Card title="Propose a motion" action={<button onClick={() => { resetAll(); setOpen(false); }} className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-[#55534E] hover:text-[#0B1B2B]">Cancel</button>}>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <Field label="Kind of action" hint="Choose this first. Some kinds, like member discipline, are executive session from the start."><select className={inputCls} value={f.category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {catSource.by === 'ai' && catSource.category === f.category && <p className="text-[13px] text-[#5C5A55]">Kind set by Classify with AI{catSource.evidence?.length ? ` from “${catSource.evidence[0]}”` : ''}. If that wording changes, the kind goes back to {CATEGORIES.find(([k]) => k === catSource.prev)?.[1] ?? 'the one chosen before'}.</p>}
          {kindNote && <p role="status" className="rounded-lg bg-[#FBF0D9] px-3 py-2 text-[13px] text-[#8A5A00]">{kindNote}</p>}
          {locked && <p className="rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">Executive session, set automatically. Member discipline is restricted to directors before anything is written: it stays out of AI processing (including “Classify with AI”), member letters and ordinary board packets.{!canRestricted && ' Only voting directors can propose it; ask the president or secretary.'}</p>}
          <Field label="Title"><input className={inputCls} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Resurface Courts 1–8" /></Field>
          <Field label="Motion text" hint="Write it the way it should appear in the minutes: “Authorize the General Manager to…”"><textarea className={inputCls} rows={4} value={f.body} onChange={(e) => set('body', e.target.value)} /></Field>
          <div className="flex items-center gap-3">
            <Button kind="secondary" onClick={suggest} busy={busy === 'suggest'} disabled={(!f.title && !f.body) || locked || f.restricted || classifyBlocked}>Classify with AI</Button>
            {hint && <span className="text-[13px] text-[#5C5A55]">{hint}</span>}
            {classifyBlocked && !locked && <span className="text-[13px] text-[#5C5A55]">Classify with AI is available once the first-screen question about restricting anyone’s membership privileges is answered No.</span>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="How the board votes"><select className={inputCls} value={f.method} onChange={(e) => set('method', e.target.value)}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Amount ($)"><input className={inputCls} value={f.amount} onChange={(e) => set('amount', e.target.value)} placeholder="121200" inputMode="decimal" /></Field>
            {(f.category === 'dues_change' || pf?.elements?.some((e: any) => e.key === 'dues_increase' && e.state !== 'rejected')) && <Field label="Annual dues increase (%)"><input className={inputCls} value={f.dues_pct} onChange={(e) => set('dues_pct', e.target.value)} inputMode="decimal" /></Field>}
            {f.method !== 'written_consent' && <Field label="Meeting"><select className={inputCls} value={f.meeting_id} onChange={(e) => set('meeting_id', e.target.value)}><option value="">Choose the meeting…</option>{meetings.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>}
          </div>
          <Field label="Why (for the record and the member letter)"><textarea className={inputCls} rows={2} value={f.rationale} onChange={(e) => set('rationale', e.target.value)} /></Field>
          {(canRestricted || locked) && <label className={`flex items-center gap-2 text-sm ${locked ? 'text-[#5C5A55]' : ''}`}><input type="checkbox" checked={f.restricted || locked} disabled={locked} onChange={(e) => set('restricted', e.target.checked)} /> Executive session (directors only; kept out of AI processing){locked && ' · required for this kind of action'}</label>}
          <ErrorLine error={error} />
          <Button onClick={save} busy={busy === 'save'} disabled={!f.title || !f.body || (locked && !canRestricted)}>Save as draft</Button>
        </div>
        <div className="lg:col-span-2">
          <p className="mb-2 text-[13px] font-semibold text-[#6B675F]">Who decides this</p>
          {pf ? <PreflightPanel pf={pf} onAnswer={onAnswer} onFigure={onFigure} onFacts={onFacts as any} factValues={factValues} borrowing={borrowing} onBorrowing={setBorrowing} /> : <p className="text-sm text-[#6B675F]">Checking the bylaws…</p>}
        </div>
      </div>
    </Card>
  );
}
