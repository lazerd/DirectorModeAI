'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { act } from './ui';
import { CONNECTOR_MODES, type ConnectorMode } from '@/lib/boardroom/boundary';

/**
 * "Did it work?" A director who just added the connector sees it flip to Connected the moment their
 * assistant makes its first call (the MCP route stamps br_people.mcp_connected_at). Polls while waiting.
 */
export function ConnectStatus({ initialAt, initialClient, demo }: { initialAt: string | null; initialClient: string | null; demo: boolean }) {
  const [at, setAt] = useState(initialAt);
  const [client, setClient] = useState(initialClient);
  const [watching, setWatching] = useState(false);
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(async () => {
      try { const r = await act<{ connected_at: string | null; client: string | null }>('my_connection'); if (r.connected_at && r.connected_at !== at) { setAt(r.connected_at); setClient(r.client); setWatching(false); } } catch { /* keep waiting */ }
    }, 4000);
    const stop = setTimeout(() => setWatching(false), 10 * 60_000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [watching, at]);
  if (demo) return <p className="text-sm text-[#5C5A55]">On the sample club the connector answers as the sample club. On your own club’s Boardroom this box turns green when your assistant is connected.</p>;
  if (at) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-full bg-[#E3EFE7] px-3 py-1 text-sm font-semibold text-[#2F5D45]">✓ {client ?? 'Your assistant'} is connected</span>
        <span className="text-sm text-[#5C5A55]">Last used {new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Try: <i>“What does our board need to decide at the next meeting?”</i></span>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm"><span className="rounded-full bg-[#F3EFE7] px-3 py-1 font-semibold text-[#5C5A55]">Not connected yet</span></p>
      {watching
        ? <p className="text-sm text-[#5C5A55]">Watching for it… finish the steps below, then ask your assistant any question about the club. This turns green when it reaches us.</p>
        : <button onClick={() => setWatching(true)} className="text-sm font-semibold text-[#7A5C2E] underline">I’m connecting now: tell me when it works</button>}
    </div>
  );
}

/**
 * The club's choice of how much a director's personal AI may read. The president, secretary or an
 * administrator changes it; everyone else sees what was chosen.
 */
export function ConnectorSetting({ initial, canEdit, demo }: { initial: ConnectorMode; canEdit: boolean; demo: boolean }) {
  const [mode, setMode] = useState<ConnectorMode>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function choose(m: ConnectorMode) {
    if (!canEdit || demo || m === mode) return;
    setBusy(true); setMsg(null);
    try { await act('ai_connector_set', { mode: m }); setMode(m); setMsg('Saved. It applies to everyone’s connector right away.'); }
    catch (e: any) { setMsg(e.message); }
    finally { setBusy(false); }
  }
  return (
    <div>
      <fieldset disabled={!canEdit || demo || busy} className="space-y-2">
        <legend className="sr-only">How much may a director’s personal AI read?</legend>
        {CONNECTOR_MODES.map((m) => (
          <label key={m.key} className={`flex cursor-pointer gap-3 rounded-lg border px-4 py-3 ${mode === m.key ? 'border-[#B08D57] bg-[#FBF6EC]' : 'border-[#E4DDD0]'} ${!canEdit || demo ? 'cursor-default' : ''}`}>
            <input type="radio" name="ai_connector" className="mt-1" checked={mode === m.key} onChange={() => choose(m.key)} />
            <span><span className="block text-sm font-semibold">{m.title}</span><span className="block text-sm text-[#5C5A55]">{m.detail}</span></span>
          </label>
        ))}
      </fieldset>
      <p className="mt-3 text-[14px] text-[#6B675F]">
        {demo ? 'The sample club shows the widest setting so you can try everything.' : canEdit ? 'Only the president, secretary or an administrator can change this.' : 'The president, secretary or an administrator chooses this for the club.'}
        {' '}Whatever the setting, executive-session records, draft minutes, unapproved financials and how anyone voted are never shared with any AI.
      </p>
      {msg && <p className="mt-2 text-sm text-[#5C5A55]">{msg}</p>}
    </div>
  );
}

/**
 * The example conversation, in ChatGPT or Claude. The provider cards above link to
 * #conversation-chatgpt / #conversation-claude; following either link picks that tab.
 */
export function ConversationSwitch({ chatgpt, claude }: { chatgpt: ReactNode; claude: ReactNode }) {
  const [host, setHost] = useState<'chatgpt' | 'claude'>('chatgpt');
  useEffect(() => {
    const read = () => { const h = window.location.hash; if (h === '#conversation-chatgpt') setHost('chatgpt'); else if (h === '#conversation-claude') setHost('claude'); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const tab = (k: 'chatgpt' | 'claude', label: string) => (
    <button type="button" role="tab" aria-selected={host === k} aria-controls={`conv-${k}`} onClick={() => setHost(k)}
      className={`inline-flex min-h-[44px] items-center rounded-lg px-4 text-sm font-semibold ${host === k ? 'bg-[#0B1B2B] text-white' : 'text-[#3F3D39] hover:bg-[#F3EFE7]'}`}>{label}</button>
  );
  return (
    <div>
      <div role="tablist" aria-label="Show the conversation in" className="mb-4 flex gap-1">{tab('chatgpt', 'In ChatGPT')}{tab('claude', 'In Claude')}</div>
      <div id="conv-chatgpt" role="tabpanel" hidden={host !== 'chatgpt'}>{chatgpt}</div>
      <div id="conv-claude" role="tabpanel" hidden={host !== 'claude'}>{claude}</div>
    </div>
  );
}
