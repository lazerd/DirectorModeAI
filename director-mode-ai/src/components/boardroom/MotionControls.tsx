'use client';

import { useState } from 'react';
import { Button, Card, ErrorLine, Field, fmtDateTime, inputCls, useAct } from './ui';

type M = { id: string; status: string; version: number; method: string; title: string; body: string; amount: string; meetingMotion: boolean; phase: 'before_meeting' | 'in_meeting' | 'no_meeting' };

/**
 * A director's own response, and the chair's controls. On a meeting motion a director's response
 * before the meeting is an advance indication, not a vote: the vote is confirmed at the meeting.
 */
export default function MotionControls({ motion, canVote, myChoice, canManage, canEdit, outstanding, lastNudge }: { motion: M; canVote: boolean; myChoice: string | null; canManage: boolean; canEdit: boolean; outstanding: number; lastNudge: string | null }) {
  const { run, busy, error } = useAct();
  const [pick, setPick] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [ed, setEd] = useState({ title: motion.title, body: motion.body, amount: motion.amount });
  const [closes, setCloses] = useState('');
  const [nudged, setNudged] = useState<string | null>(null);
  const consent = motion.method === 'written_consent';
  const secret = motion.method === 'secret_ballot';
  const advance = motion.meetingMotion && !secret;
  const secretNotYet = motion.meetingMotion && secret && motion.phase === 'before_meeting';
  const title = consent ? 'Your written consent' : advance ? 'Your advance indication' : 'Your secret ballot';

  return (
    <>
      {canVote && (
        <Card title={title}>
          {advance && <p className="mb-3 rounded-md bg-[#F3F0EA] px-3 py-2 text-xs text-[#5C5A55]">Not a vote. This tells the board where you’re leaning. The vote is taken at the meeting, on the final text, by the directors present; the secretary confirms each vote there. If the text is amended, your indication no longer applies.</p>}
          {secretNotYet ? <p className="text-sm text-[#5C5A55]">The secret ballot opens when the meeting starts. Directors marked present vote from their own devices during the meeting.</p>
          : myChoice && !pick ? (
            <p className="text-sm">{secret ? <>You cast your secret ballot on version {motion.version}.</> : consent ? <>You {myChoice === 'yes' ? 'consented' : myChoice === 'recuse' ? 'recused yourself' : 'declined to consent'} on version {motion.version}.</> : <>Your advance indication on version {motion.version}: <b>{myChoice}</b>.</>}{!secret && <button className="ml-2 font-semibold text-[#7A5C2E]" onClick={() => setPick(myChoice)}>Change</button>}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {(consent ? [['yes', 'I consent'], ['no', 'I do not consent'], ['recuse', 'I have a conflict']] : [['yes', advance ? 'Leaning yes' : 'Yes'], ['no', advance ? 'Leaning no' : 'No'], ['abstain', advance ? 'Expect to abstain' : 'Abstain'], ...(secret ? [] : [['recuse', 'Recuse (conflict)']])]).map(([k, l]) => (
                  <button key={k} onClick={() => setPick(k)} className={`rounded-lg px-4 py-2 text-sm font-semibold ring-1 transition ${pick === k ? 'bg-[#0B1B2B] text-white ring-[#0B1B2B]' : 'bg-white ring-[#D9D1C2] hover:bg-[#FAF7F1]'}`}>{l}</button>
                ))}
              </div>
              {pick && (
                <div className="mt-4 rounded-lg border border-[#E3D2B0] bg-[#FBF6EC] p-4">
                  <p className="text-xs font-semibold text-[#7A5C2E]">Confirm</p>
                  <p className="mt-1 text-sm">{consent ? (pick === 'yes' ? 'You are consenting in writing to' : pick === 'recuse' ? 'You are recording a conflict on' : 'You are declining to consent to') : advance ? <>Your non-binding indication (<b>{pick}</b>) on</> : <>You are voting <b>{pick}</b> on</>} version {motion.version}:</p>
                  <p className="mt-2 font-br-serif text-[15px] italic">“{motion.body}”</p>
                  {consent && pick === 'yes' && <p className="mt-2 text-xs text-[#5C5A55]">Your consent is recorded with your name, the time and this exact text, and filed with the minutes. It takes effect only if every director in office consents.</p>}
                  {consent && pick === 'recuse' && <p className="mt-2 text-xs text-[#5C5A55]">A conflict on a written consent goes to the secretary and counsel. ClubMode won’t treat the consent as complete on its own.</p>}
                  <div className="mt-3 flex gap-2">
                    <Button busy={busy === 'vote'} onClick={async () => { const r = await run('vote', { id: motion.id, choice: pick, version: motion.version }); if (r) setPick(null); }}>{consent ? 'Confirm' : advance ? 'Save my indication' : 'Cast my ballot'}</Button>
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
        <Card title="Chair and secretary">
          <div className="flex flex-wrap items-end gap-2">
            {canManage && motion.status === 'draft' && (
              <>
                {consent && <Field label="Consents due by"><input type="datetime-local" className={inputCls} value={closes} onChange={(e) => setCloses(e.target.value)} /></Field>}
                <Button busy={busy === 'motion_open'} onClick={() => run('motion_open', { id: motion.id, closes_at: closes || null })}>{consent ? 'Send for written consent' : advance ? 'Open for advance indications' : 'Open'}</Button>
              </>
            )}
            {canManage && motion.status === 'open' && (
              <>
                <Button kind="brass" busy={busy === 'nudge'} disabled={outstanding === 0} onClick={async () => { const r = await run('nudge', { id: motion.id }); if (r) setNudged(`Reminded ${r.sent} director${r.sent === 1 ? '' : 's'} by email${r.skipped ? ` (${r.skipped} demo or unreachable skipped)` : ''}.`); }}>Remind {outstanding} who haven’t responded</Button>
                {consent && <Button kind="secondary" busy={busy === 'motion_close'} onClick={() => run('motion_close', { id: motion.id })}>Close (not adopted unless every director consented)</Button>}
                {motion.meetingMotion && secret && motion.phase === 'in_meeting' && <Button kind="secondary" busy={busy === 'motion_close'} onClick={() => run('motion_close', { id: motion.id })}>Close the ballot and record the result</Button>}
              </>
            )}
            {canEdit && <Button kind="ghost" onClick={() => setEditing((x) => !x)}>Amend text</Button>}
            {canEdit && <Button kind="danger" busy={busy === 'motion_withdraw'} onClick={() => run('motion_withdraw', { id: motion.id })}>Withdraw</Button>}
          </div>
          {motion.meetingMotion && !secret && <p className="mt-3 text-xs text-[#5C5A55]">{motion.phase === 'before_meeting' ? 'The result can’t be recorded before the meeting starts. At the meeting, use “Record the vote taken at the meeting”: confirm each present director’s vote on the final text.' : 'Use “Record the vote taken at the meeting” to confirm each present director’s vote on the final text.'}</p>}
          {(nudged || lastNudge) && <p className="mt-2 text-xs text-[#5C5A55]">{nudged ?? `Last reminder ${fmtDateTime(lastNudge)}.`}</p>}
          {editing && (
            <div className="mt-4 space-y-3 rounded-lg bg-[#FBF9F5] p-4">
              <Field label="Title"><input className={inputCls} value={ed.title} onChange={(e) => setEd({ ...ed, title: e.target.value })} /></Field>
              <Field label="Motion text"><textarea rows={4} className={inputCls} value={ed.body} onChange={(e) => setEd({ ...ed, body: e.target.value })} /></Field>
              <Field label="Amount ($)"><input className={inputCls} value={ed.amount} onChange={(e) => setEd({ ...ed, amount: e.target.value })} /></Field>
              <p className="text-xs text-[#8A5A00]">Saving creates version {motion.version + 1}. {consent ? 'Consents already given stay as history, and every director consents again to the new text.' : 'Advance indications on earlier text stay as history only. The vote is taken on the final version.'}</p>
              <Button busy={busy === 'motion_amend'} onClick={async () => { if (await run('motion_amend', { id: motion.id, ...ed })) setEditing(false); }}>Save new version</Button>
            </div>
          )}
          <ErrorLine error={error} />
        </Card>
      )}
    </>
  );
}
