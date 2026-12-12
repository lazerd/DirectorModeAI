'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { act } from './ui';
import type { FactGroup, FactKind, FactValue } from '@/lib/boardroom/facts';

/** On the propose form the facts stay in the form: confirm (sig) or withdraw (null), and values entered. */
export type FactAnswerFn = (kind: FactKind, change: { confirm?: string | null; values?: Record<string, FactValue> }) => void;

const money = (s: string): number | null => { const n = Number(s.replace(/[$,\s]/g, '')); return s.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
const inputKey = (key: string) => (key === 'excluded' ? 'excluded_max_cents' : key === 'renewals' ? 'renewal_cancellable' : key === 'termination' ? 'club_can_terminate' : key);

/**
 * Round 8: the few material facts that decide who can approve the motion, per kind (contract, dues, borrowing,
 * lease, discipline, election, interested director). Prefilled from the wording, the fields and Classify;
 * a person fills in what the wording leaves open and confirms the group. A confirmation counts only for exactly
 * what is shown: change the wording or a value and it lapses. Unknown or disputed facts can't be confirmed.
 */
export default function FactsPanel({ facts, motionId, onAnswer, editable, values = {}, canAccept = false }: { facts: FactGroup[]; motionId?: string; onAnswer?: FactAnswerFn; editable: boolean; values?: Partial<Record<FactKind, Record<string, FactValue>>>; canAccept?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  if (!facts?.length) return null;

  async function send(kind: FactKind, answer: 'confirm' | 'clear' | 'values', vals?: Record<string, FactValue>, sig?: string) {
    setError(null);
    if (onAnswer) return onAnswer(kind, answer === 'confirm' ? { confirm: sig } : answer === 'clear' ? { confirm: null } : { values: vals, confirm: null });
    if (!motionId) return;
    setBusy(kind);
    try { await act('motion_fact_confirm', { id: motionId, kind, answer, sig, ...(vals !== undefined ? { values: vals } : {}) }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  function enter(g: FactGroup, itemKey: string, kind: 'money' | 'yesno' | 'text' | 'choice', raw: string) {
    const k = inputKey(itemKey);
    const v = kind === 'money' ? money(raw) : raw.trim() || null;
    const next = { ...(values[g.kind] ?? {}) };
    if (v == null) delete next[k]; else next[k] = v;
    // Round 10: a new screen answer starts over (its reason and any acceptance were for the earlier answer).
    if (g.kind === 'screen' && !k.endsWith('_reason')) { delete next[`${k}_reason`]; delete next[`${k}_accepted_by`]; }
    send(g.kind, 'values', next);
  }
  async function accept(key: string) {
    if (!motionId) return;
    setBusy('screen'); setError(null);
    try { await act('motion_screen_accept', { id: motionId, key }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  const btn = 'inline-flex min-h-[44px] items-center rounded-md px-3 text-[13px] font-semibold ring-1 disabled:opacity-50 sm:min-h-[34px]';
  const when = (at: string | null) => (at ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' }) : null);
  return (
    <div className="space-y-2">
      {facts.map((g) => {
        const blocked = g.unknown.length > 0 || g.disputes.length > 0 || (g.pending ?? []).length > 0;
        return (
          <div key={g.kind} className={`rounded-md p-2.5 text-[13px] ${g.confirmed ? 'bg-white ring-1 ring-[#EFE9DE]' : blocked ? 'border border-[#EBCFC6] bg-[#FBF1EE]' : 'border border-[#E8C9A0] bg-[#FFF8EC]'}`}>
            <p className="font-semibold text-[#2A3340]">{g.title}: the facts that decide who approves{g.confirmed ? ' (confirmed)' : ''}</p>
            {g.timeline && g.timeline.length > 1 && (
              <table className="mt-1 w-full text-left text-[13px]">
                <tbody>{g.timeline.map((s, i) => <tr key={i}><td className="pr-2 text-[#6B675F]">{s.label}</td><td className="font-semibold">${(s.cents / 100).toLocaleString('en-US', { minimumFractionDigits: s.cents % 100 ? 2 : 0 })}</td><td className="text-[#6B675F]">{s.proposed ? 'proposed' : ''}</td></tr>)}</tbody>
              </table>
            )}
            <dl className="mt-1 grid gap-0.5">
              {g.items.map((i) => (
                <div key={i.key} className={i.unknown ? 'text-[#8E3A28]' : ''}>
                  <dt className="inline text-[#6B675F]">{i.label}: </dt>
                  <dd className={`inline ${i.result ? 'font-semibold' : ''}`}>{i.text}</dd>
                  {editable && i.input && (
                    <span className="ml-1 inline-flex flex-wrap items-center gap-1 align-middle">
                      {i.input.kind === 'choice' ? (
                        <>
                          {(i.input.options ?? []).map((o) => {
                            const on = values[g.kind]?.[i.key] === o.value;
                            return <button key={o.value} type="button" disabled={busy === g.kind} aria-pressed={on} aria-label={`${i.input!.question} ${o.label}`} onClick={() => enter(g, i.key, 'choice', on ? '' : o.value)}
                              className={`${btn} ${on ? 'bg-[#2A3340] text-white ring-[#2A3340]' : 'bg-white text-[#2A3340] ring-[#D9D1C2]'}`}>{o.label}{!values[g.kind]?.[i.key] && i.input!.suggested === o.value ? ' (suggested)' : ''}</button>;
                          })}
                          {g.kind === 'screen' && values.screen?.[i.key] === 'no' && g.disputes.some((d) => d.includes(i.label)) && (
                            <input aria-label="Why it doesn’t apply" placeholder="Why it doesn’t apply (at least five real words)" disabled={busy === g.kind} value={draft[`screen.${i.key}_reason`] ?? String(values.screen?.[`${i.key}_reason`] ?? '')}
                              onChange={(e) => setDraft((d) => ({ ...d, [`screen.${i.key}_reason`]: e.target.value }))}
                              onBlur={(e) => enter(g, `${i.key}_reason`, 'text', e.target.value)} className="min-h-[34px] w-72 rounded border border-[#E4DDD0] bg-white px-1.5 text-[13px]" />
                          )}
                        </>
                      ) : i.input.kind === 'yesno' ? (
                        <select aria-label={i.input.question} disabled={busy === g.kind} value={String(values[g.kind]?.[inputKey(i.key)] ?? '')} onChange={(e) => enter(g, i.key, 'yesno', e.target.value)} className="min-h-[34px] rounded border border-[#E4DDD0] bg-white px-1 text-[13px]">
                          <option value="">{i.input.question}</option><option value="yes">Yes</option><option value="no">No</option>
                        </select>
                      ) : (
                        <>
                          <input aria-label={i.input.question} placeholder={i.input.question} disabled={busy === g.kind} value={draft[`${g.kind}.${i.key}`] ?? (values[g.kind]?.[inputKey(i.key)] != null ? String(i.input.kind === 'money' ? Number(values[g.kind]![inputKey(i.key)]) / 100 : values[g.kind]![inputKey(i.key)]) : '')}
                            onChange={(e) => setDraft((d) => ({ ...d, [`${g.kind}.${i.key}`]: e.target.value }))}
                            onBlur={(e) => enter(g, i.key, i.input!.kind as 'money' | 'text', e.target.value)} className="min-h-[34px] w-56 rounded border border-[#E4DDD0] bg-white px-1.5 text-[13px]" />
                        </>
                      )}
                    </span>
                  )}
                </div>
              ))}
            </dl>
            {g.result && <p className="mt-1 text-[#2A3340]">{g.result}</p>}
            {g.disputes.map((m, k) => <p key={k} className="mt-1 font-semibold text-[#8E3A28]">{m}</p>)}
            {g.kind === 'screen' && motionId && canAccept && g.items.filter((i) => values.screen?.[i.key] === 'no' && values.screen?.[`${i.key}_reason`] && !values.screen?.[`${i.key}_accepted_by`] && g.disputes.some((d) => d.includes(i.label))).map((i) => (
              <button key={i.key} type="button" disabled={busy === 'screen'} onClick={() => accept(i.key)} className={`${btn} mt-1 mr-2 bg-white text-[#2A3340] ring-[#D9D1C2]`}>Accept the override on “{i.label}”</button>
            ))}
            {g.confirmed ? (
              <p className="mt-1 text-[#6B675F]">{g.by ? `Confirmed by ${g.by}` : 'Confirmed'}{when(g.at) ? `, ${when(g.at)}` : ''}.{editable && <button type="button" disabled={busy === g.kind} onClick={() => send(g.kind, 'clear')} className="ml-2 font-semibold text-[#7A5C2E]">Change</button>}</p>
            ) : editable ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button type="button" disabled={blocked || busy === g.kind} onClick={() => send(g.kind, 'confirm', undefined, g.sig)} className={`${btn} bg-[#0B1B2B] text-white ring-[#0B1B2B]`}>Confirm these facts</button>
                <span className="text-[#5C4518]">{(g.pending ?? []).length ? 'Answer every question first.' : blocked ? 'Settle what’s marked first: fill it in, or correct the motion text.' : 'Wrong? Correct the motion text or the fields above.'}</span>
              </div>
            ) : <p className="mt-1 text-[#8A5A00]">The proposer, president or secretary confirms these.</p>}
          </div>
        );
      })}
      {error && <p className="text-[13px] text-[#A24936]">{error}</p>}
    </div>
  );
}
