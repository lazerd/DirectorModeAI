'use client';

import { useState } from 'react';
import { Button, Card, ErrorLine, Field, fmtDateTime, inputCls, useAct } from './ui';

type M = { id: string; status: string; version: number; method: string; title: string; body: string; amount: string };

export default function MotionControls({ motion, canVote, myChoice, canManage, canEdit, outstanding, lastNudge }: { motion: M; canVote: boolean; myChoice: string | null; canManage: boolean; canEdit: boolean; outstanding: number; lastNudge: string | null }) {
  const { run, busy, error } = useAct();
  const [pick, setPick] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [ed, setEd] = useState({ title: motion.title, body: motion.body, amount: motion.amount });
  const [closes, setCloses] = useState('');
  const [nudged, setNudged] = useState<string | null>(null);
  const consent = motion.method === 'written_consent';

  return (
    <>
      {canVote && (
        <Card title={consent ? 'Your written consent' : 'Your vote'}>
          {myChoice && !pick ? (
            <p className="text-sm">You {motion.method === 'secret_ballot' ? 'cast your secret ballot' : <>voted <b>{myChoice}</b></>} on version {motion.version}.{motion.method !== 'secret_ballot' && <button className="ml-2 font-semibold text-[#7A5C2E]" onClick={() => setPick(myChoice)}>Change</button>}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {(consent ? [['yes', 'I consent'], ['no', 'I do not consent']] : [['yes', 'Yes'], ['no', 'No'], ['abstain', 'Abstain'], ...(motion.method === 'secret_ballot' ? [] : [['recuse', 'Recuse (conflict)']])]).map(([k, l]) => (
                  <button key={k} onClick={() => setPick(k)} className={`rounded-lg px-4 py-2 text-sm font-semibold ring-1 transition ${pick === k ? 'bg-[#0B1B2B] text-white ring-[#0B1B2B]' : 'bg-white ring-[#D9D1C2] hover:bg-[#FAF7F1]'}`}>{l}</button>
                ))}
              </div>
              {pick && (
                <div className="mt-4 rounded-lg border border-[#E3D2B0] bg-[#FBF6EC] p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#7A5C2E]">Confirm</p>
                  <p className="mt-1 text-sm">You are {consent ? (pick === 'yes' ? 'consenting in writing to' : 'declining to consent to') : <>voting <b>{pick}</b> on</>} version {motion.version}:</p>
                  <p className="mt-2 font-br-serif text-[15px] italic">“{motion.body}”</p>
                  {consent && pick === 'yes' && <p className="mt-2 text-xs text-[#5C5A55]">Your electronic signature on this consent is recorded with your name and the time, and filed with the minutes.</p>}
                  <div className="mt-3 flex gap-2">
                    <Button busy={busy === 'vote'} onClick={async () => { const r = await run('vote', { id: motion.id, choice: pick, version: motion.version }); if (r) setPick(null); }}>Confirm {consent ? (pick === 'yes' ? 'consent' : '') : 'vote'}</Button>
                    <Button kind="ghost" onClick={() => setPick(null)}>Cancel</Button>
                  </div>
                </div>
              )}
            </>
          )}
          <ErrorLine error={error} />
        </Card>
      )}

      {(canManage || canEdit) && ['draft', 'open'].includes(motion.status) && (
        <Card title="Chair & secretary">
          <div className="flex flex-wrap items-end gap-2">
            {canManage && motion.status === 'draft' && (
              <>
                <Field label="Voting closes"><input type="datetime-local" className={inputCls} value={closes} onChange={(e) => setCloses(e.target.value)} /></Field>
                <Button busy={busy === 'motion_open'} onClick={() => run('motion_open', { id: motion.id, closes_at: closes || null })}>Open voting</Button>
              </>
            )}
            {canManage && motion.status === 'open' && (
              <>
                <Button kind="brass" busy={busy === 'nudge'} disabled={outstanding === 0} onClick={async () => { const r = await run('nudge', { id: motion.id }); if (r) setNudged(`Reminded ${r.sent} director${r.sent === 1 ? '' : 's'} by email${r.skipped ? ` (${r.skipped} demo or unreachable skipped)` : ''}.`); }}>Nudge {outstanding} who haven’t voted</Button>
                <Button kind="secondary" busy={busy === 'motion_close'} onClick={() => run('motion_close', { id: motion.id })}>Close voting &amp; record result</Button>
              </>
            )}
            {canEdit && <Button kind="ghost" onClick={() => setEditing((x) => !x)}>Amend text</Button>}
            {canEdit && <Button kind="danger" busy={busy === 'motion_withdraw'} onClick={() => run('motion_withdraw', { id: motion.id })}>Withdraw</Button>}
          </div>
          {(nudged || lastNudge) && <p className="mt-2 text-xs text-[#5C5A55]">{nudged ?? `Last reminder ${fmtDateTime(lastNudge)}.`}</p>}
          {editing && (
            <div className="mt-4 space-y-3 rounded-lg bg-[#FBF9F5] p-4">
              <Field label="Title"><input className={inputCls} value={ed.title} onChange={(e) => setEd({ ...ed, title: e.target.value })} /></Field>
              <Field label="Motion text"><textarea rows={4} className={inputCls} value={ed.body} onChange={(e) => setEd({ ...ed, body: e.target.value })} /></Field>
              <Field label="Amount ($)"><input className={inputCls} value={ed.amount} onChange={(e) => setEd({ ...ed, amount: e.target.value })} /></Field>
              <p className="text-xs text-[#8A5A00]">Saving creates version {motion.version + 1}. Votes and consents already given stay as history, and every director votes again on the new text.</p>
              <Button busy={busy === 'motion_amend'} onClick={async () => { if (await run('motion_amend', { id: motion.id, ...ed })) setEditing(false); }}>Save new version</Button>
            </div>
          )}
          <ErrorLine error={error} />
        </Card>
      )}
    </>
  );
}
