'use client';

import { useState } from 'react';
import { Badge, btnCls, Button, Card, ErrorLine, Field, fmtDateTime, inputCls, useAct } from './ui';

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
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const consent = motion.method === 'written_consent';
  const secret = motion.method === 'secret_ballot';
  const advance = motion.meetingMotion && !secret;
  const secretNotYet = motion.meetingMotion && secret && motion.phase === 'before_meeting';
  const title = consent ? 'Your written consent' : advance ? 'Your advance indication' : 'Your secret ballot';

  return (
    <>
      {canVote && (
        <Card title={title} action={advance ? <Badge tone="gray">Nonbinding</Badge> : consent ? <Badge tone="blue">Binding when unanimous</Badge> : undefined}>
          {advance && <p className="mb-4 rounded-md bg-[#F3F0EA] px-3 py-2.5 text-sm text-[#55534E]">Not a vote. This tells the board where you’re leaning. The vote is taken at the meeting, on the final text, by the directors present; the secretary confirms each vote there. If the text is amended, your indication no longer applies.</p>}
          {secretNotYet ? <p className="text-[15px] text-[#55534E]">The secret ballot opens when the meeting starts. Directors marked present vote from their own devices during the meeting.</p>
          : myChoice && !pick ? (
            <p className="text-[15px]">{secret ? <>You cast your secret ballot on version {motion.version}.</> : consent ? <>You {myChoice === 'yes' ? 'consented' : myChoice === 'recuse' ? 'recused yourself' : 'declined to consent'} on version {motion.version}.</> : <>Your advance indication on version {motion.version}: <b>{myChoice}</b>.</>}{!secret && <Button kind="link" className="ml-1 text-[15px]" onClick={() => setPick(myChoice)}>Change</Button>}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {(consent ? [['yes', 'I consent'], ['no', 'I do not consent'], ['recuse', 'I have a conflict']] : [['yes', advance ? 'Leaning yes' : 'Yes'], ['no', advance ? 'Leaning no' : 'No'], ['abstain', advance ? 'Expect to abstain' : 'Abstain'], ...(secret ? [] : [['recuse', 'Recuse (conflict)']])]).map(([k, l]) => (
                  <button key={k} onClick={() => setPick(k)} aria-pressed={pick === k} className={btnCls(pick === k ? 'primary' : 'secondary')}>{l}</button>
                ))}
              </div>
              {pick && (
                <div className="mt-4 rounded-lg border border-[#E3D2B0] bg-[#FBF6EC] p-4">
                  <p className="text-[13px] font-semibold text-[#6B4F22]">Confirm</p>
                  <p className="mt-1 text-[15px]">{consent ? (pick === 'yes' ? 'You are consenting in writing to' : pick === 'recuse' ? 'You are recording a conflict on' : 'You are declining to consent to') : advance ? <>Your non-binding indication (<b>{pick}</b>) on</> : <>You are voting <b>{pick}</b> on</>} version {motion.version}:</p>
                  <p className="mt-2 font-br-serif text-base italic">“{motion.body}”</p>
                  {consent && pick === 'yes' && <p className="mt-2 text-[13px] text-[#55534E]">Your consent is recorded with your name, the time and this exact text, and filed with the minutes. It takes effect only if every director in office consents.</p>}
                  {consent && pick === 'recuse' && <p className="mt-2 text-[13px] text-[#55534E]">A conflict on a written consent goes to the secretary and counsel. ClubMode won’t treat the consent as complete on its own.</p>}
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
                <Button kind="primary" busy={busy === 'nudge'} disabled={outstanding === 0} onClick={async () => { const r = await run('nudge', { id: motion.id }); if (r) setNudged(`Reminded ${r.sent} director${r.sent === 1 ? '' : 's'} by email${r.skipped ? ` (${r.skipped} demo or unreachable skipped)` : ''}.`); }}>Remind {outstanding} who haven’t responded</Button>
                {consent && <Button kind="secondary" busy={busy === 'motion_close'} onClick={() => run('motion_close', { id: motion.id })}>Close (not adopted unless every director consented)</Button>}
                {motion.meetingMotion && secret && motion.phase === 'in_meeting' && <Button kind="secondary" busy={busy === 'motion_close'} onClick={() => run('motion_close', { id: motion.id })}>Close the ballot and record the result</Button>}
              </>
            )}
            {canEdit && <Button kind="secondary" aria-expanded={editing} onClick={() => setEditing((x) => !x)}>Amend text</Button>}
            {/* Withdrawing is rare and final: it sits in a secondary menu and asks once more. */}
            {canEdit && (
              <details className="group relative w-full sm:w-auto">
                <summary className={btnCls('ghost', 'list-none cursor-pointer [&::-webkit-details-marker]:hidden')}>
                  More actions
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="transition-transform group-open:rotate-180"><path d="M4 6l4 4 4-4" /></svg>
                </summary>
                <div className="z-20 mt-1 w-full rounded-lg sm:absolute sm:left-0 sm:w-72 border border-[#E4DDD0] bg-white p-2 shadow-lg">
                  {!confirmWithdraw ? (
                    <button type="button" onClick={() => setConfirmWithdraw(true)} className="flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-[15px] font-semibold text-[#8E3A28] hover:bg-[#FBF1EE]">Withdraw motion</button>
                  ) : (
                    <div className="p-2">
                      <p className="text-sm text-[#55534E]">Withdraw this motion? It can’t be voted on after this.</p>
                      <div className="mt-3 flex gap-2">
                        <Button kind="destructive" busy={busy === 'motion_withdraw'} onClick={() => run('motion_withdraw', { id: motion.id })}>Withdraw</Button>
                        <Button kind="ghost" onClick={() => setConfirmWithdraw(false)}>Cancel</Button>
                      </div>
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>
          {motion.meetingMotion && !secret && <p className="mt-3 text-[13px] text-[#55534E]">{motion.phase === 'before_meeting' ? 'The result can’t be recorded before the meeting starts. At the meeting, use “Record the vote taken at the meeting”: confirm each present director’s vote on the final text.' : 'Use “Record the vote taken at the meeting” to confirm each present director’s vote on the final text.'}</p>}
          {(nudged || lastNudge) && <p className="mt-2 text-[13px] text-[#55534E]">{nudged ?? `Last reminder ${fmtDateTime(lastNudge)}.`}</p>}
          {editing && (
            <div className="mt-4 space-y-3 rounded-lg bg-[#FBF9F5] p-4">
              <Field label="Title"><input className={inputCls} value={ed.title} onChange={(e) => setEd({ ...ed, title: e.target.value })} /></Field>
              <Field label="Motion text"><textarea rows={4} className={inputCls} value={ed.body} onChange={(e) => setEd({ ...ed, body: e.target.value })} /></Field>
              <Field label="Amount ($)"><input className={inputCls} value={ed.amount} onChange={(e) => setEd({ ...ed, amount: e.target.value })} /></Field>
              <p className="text-[13px] text-[#7A4F00]">Saving creates version {motion.version + 1}. {consent ? 'Consents already given stay as history, and every director consents again to the new text.' : 'Advance indications on earlier text stay as history only. The vote is taken on the final version.'}</p>
              <Button busy={busy === 'motion_amend'} onClick={async () => { const r = await run('motion_amend', { id: motion.id, ...ed }); if (r) { setEditing(false); setNudged(r.paused ? 'Voting is paused and the motion is back in draft: the new wording leaves something unresolved (see “Who decides”). Resolve it, then open voting again.' : null); } }}>Save new version</Button>
            </div>
          )}
          <ErrorLine error={error} />
        </Card>
      )}
    </>
  );
}
