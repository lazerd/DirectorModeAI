'use client';

/**
 * clubmode.ai/text: connect your phone to your agents.
 * Two ways: real text messages (tick the consent box, then text the JOIN code from
 * your phone) or Telegram (one tap opens the bot already linked). After that the agents
 * text a morning huddle and an evening recap, and answer anything you send.
 */
import { useCallback, useEffect, useState } from 'react';
import { STAFF_TEXT_CONSENT } from '@/lib/smsConsent';

type LineOut = { channel: 'sms' | 'telegram'; status: 'pending' | 'active' | 'stopped'; to: string | null; morning: boolean; evening: boolean; otherClub: boolean };
type Card = { sms: boolean; answers: boolean; url: string | null; owner: boolean };
type State = { club: string; smsNumber: string; telegram: string | null; consent: string; lines: LineOut[]; card?: Card };

// The tick survives the trip through sign-in and club setup (same browser tab), so nobody
// agrees twice. It is still their own tick on this page's wording.
const AGREED_KEY = 'cm_text_agreed';
const RESUME_KEY = 'cm_text_resume';
const stored = (k: string) => { try { return window.sessionStorage.getItem(k) === '1'; } catch { return false; } };
const store = (k: string, on: boolean) => { try { on ? window.sessionStorage.setItem(k, '1') : window.sessionStorage.removeItem(k); } catch { /* private mode */ } };
const onPhone = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

const C = { bg: '#F4EEE2', card: '#FFFDF8', ink: '#17301F', mute: '#5A6657', line: '#E2D8C4', green: '#1F4D3A', ball: '#D7F25A' };
const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 18, padding: 20, marginBottom: 16 };
const btn: React.CSSProperties = { display: 'inline-block', background: C.green, color: '#fff', border: 0, borderRadius: 999, padding: '12px 20px', fontWeight: 800, cursor: 'pointer', textDecoration: 'none', fontSize: 16 };
const ghost: React.CSSProperties = { background: 'none', border: `1px solid ${C.line}`, borderRadius: 999, padding: '8px 14px', cursor: 'pointer', color: C.ink, fontWeight: 700 };

export default function TextPage() {
  const [s, setS] = useState<State | null>(null);
  const [signin, setSignin] = useState(false);
  const [needsClub, setNeedsClub] = useState(false);
  const [agreed, setAgreedState] = useState(false);
  const setAgreed = (on: boolean) => { setAgreedState(on); store(AGREED_KEY, on); };
  useEffect(() => { if (stored(AGREED_KEY)) setAgreedState(true); }, []);
  const [join, setJoin] = useState<{ channel: 'sms' | 'telegram'; code: string; href: string; qr?: string | null } | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const r = await fetch('/api/text/link', { cache: 'no-store' });
    if (r.status === 401) { setSignin(true); return; }
    const j = await r.json();
    if (j.needsClub) { setNeedsClub(true); return; }
    if (!r.ok) { setErr(j.error || 'Could not load.'); return; }
    setS(j);
  }, []);
  useEffect(() => { load(); }, [load]);
  // While a code is out, look for the phone to connect.
  useEffect(() => {
    if (!join) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [join, load]);

  const line = (ch: 'sms' | 'telegram') => s?.lines.find((l) => l.channel === ch);
  const active = (ch: 'sms' | 'telegram') => line(ch)?.status === 'active' && !!line(ch)?.to;
  useEffect(() => { if (join && active(join.channel)) setJoin(null); }); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(channel: 'sms' | 'telegram', ok = agreed) {
    setErr('');
    const r = await fetch('/api/text/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel, agreed: ok }) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error || 'Could not start.'); return; }
    setJoin({ channel, code: j.code, href: j.href, qr: j.qr });
    if (channel === 'telegram') window.open(j.href, '_blank');
    // On a phone, one tap does it: their texting app opens with the message already written.
    else if (onPhone()) window.location.href = j.href;
  }
  // Back from sign-in or club setup with the box already ticked: pick up where they left off.
  useEffect(() => {
    if (!s || join || !stored(RESUME_KEY)) return;
    store(RESUME_KEY, false);
    if (stored(AGREED_KEY) && !active('sms')) start('sms', true);
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  async function patch(channel: string, body: Record<string, unknown>) {
    await fetch('/api/text/link', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel, ...body }) });
    load();
  }
  async function disconnect(channel: string) {
    await fetch(`/api/text/link?channel=${channel}`, { method: 'DELETE' });
    load();
  }

  const wrap = (kids: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.ink, fontFamily: 'Nunito, system-ui, sans-serif' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '32px 18px 60px' }}>
        <h1 style={{ fontSize: 30, fontWeight: 900, margin: '0 0 6px' }}>Your agents, by text</h1>
        <p style={{ color: C.mute, margin: '0 0 22px', fontSize: 16 }}>
          Every morning your agents text you what needs you. Reply with a number, then YES. Text them anything, any time.
        </p>
        {kids}
      </div>
    </div>
  );

  // Signed out: the same opt-in screen, readable by anyone (carrier reviewers must be able
  // to see every opt-in path without logging in, 30909). Connecting still needs a sign-in.
  if (signin) return wrap(
    <>
      <div style={card}>
        <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>Text messages</div>
        <p style={{ margin: '0 0 10px', color: C.mute }}>Club directors connect their own phone in two steps:</p>
        <ol style={{ margin: '0 0 14px', paddingLeft: 20, lineHeight: 1.6 }}>
          <li>Tick the box below to agree to texts. It starts unticked.</li>
          <li>Text the one-time JOIN code this page shows you to <b>(816) 684-6936</b> from your own phone. Nothing is sent to a number until that text arrives.</li>
        </ol>
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '6px 0 14px', fontSize: 14, color: C.mute, lineHeight: 1.45 }}>
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 3 }} />
          <span>{STAFF_TEXT_CONSENT} <a href="/sms" style={{ color: C.green }}>Details</a> · <a href="/privacy" style={{ color: C.green }}>Privacy</a> · <a href="/terms" style={{ color: C.green }}>Terms</a></span>
        </label>
        <a style={{ ...btn, opacity: agreed ? 1 : 0.45, pointerEvents: agreed ? 'auto' : 'none' }} href="/login?next=/text" onClick={() => store(RESUME_KEY, true)}>Sign in to connect my phone</a>
      </div>
      <p style={{ color: C.mute, fontSize: 14 }}>Only for directors of clubs on ClubMode. Members never get these texts.</p>
    </>,
  );
  if (needsClub) return wrap(
    <div style={card}>
      <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>First, set up your club</div>
      <p style={{ margin: '0 0 14px', color: C.mute }}>Your agents work for a club. Name yours (about a minute), then come back here to connect your phone.</p>
      <a style={btn} href="/start?next=/text" onClick={() => store(RESUME_KEY, true)}>Set up my club</a>
    </div>,
  );
  if (!s) return wrap(<p style={{ color: C.mute }}>{err || 'Loading…'}</p>);

  const lineCard = (ch: 'sms' | 'telegram', l: LineOut) => (
    <div style={card} key={ch}>
      <div style={{ fontWeight: 900, fontSize: 18 }}>{ch === 'sms' ? 'Text messages' : 'Telegram'}: connected</div>
      <p style={{ color: C.mute, margin: '4px 0 12px' }}>
        {s.club} agents → {l.to}
        {l.otherClub ? ' (a different club than the one you have open now)' : ''}
      </p>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8 }}>
        <input type="checkbox" checked={l.morning} onChange={(e) => patch(ch, { morning: e.target.checked })} /> Morning text, 7am
      </label>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <input type="checkbox" checked={l.evening} onChange={(e) => patch(ch, { evening: e.target.checked })} /> Evening recap, 6pm (only when something happened)
      </label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {l.otherClub && <button style={ghost} onClick={() => patch(ch, { club: 'this' })}>Use {s.club} instead</button>}
        <button style={ghost} onClick={() => disconnect(ch)}>Disconnect</button>
      </div>
    </div>
  );

  return wrap(
    <>
      {err && <p style={{ color: '#B23B3B', fontWeight: 700 }}>{err}</p>}

      {/* Connected, but typed questions are metered: say it here, where the text sends them. */}
      {s.card?.answers && (active('sms') || active('telegram')) && (
        <div style={card}>
          <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>One thing left: a card on file</div>
          <p style={{ margin: '0 0 12px', color: C.mute }}>
            Your morning list, MENU, YES and SKIP already work. For your agents to answer what you type in your own words, your club needs a card on file. It costs a few cents per answer.
          </p>
          {s.card.url ? <a style={btn} href={s.card.url}>Add a card</a> : <p style={{ margin: 0, fontWeight: 700 }}>{s.card.owner ? 'Card checkout is not open yet.' : 'Your club owner can add it.'}</p>}
        </div>
      )}

      {active('sms') ? lineCard('sms', line('sms')!) : (
        <div style={card}>
          <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>Text messages</div>
          {join?.channel === 'sms' ? (
            <>
              <p style={{ margin: '0 0 12px' }}>One last step: from your phone, text <b>JOIN {join.code}</b> to <b>{s.smsNumber}</b>.</p>
              <a style={btn} href={join.href}>Open my texts</a>
              {join.qr && !onPhone() && (
                <div style={{ margin: '14px 0 0' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={join.qr} alt="Scan with your phone's camera to open the text, already written" width={160} height={160} style={{ borderRadius: 10, border: `1px solid ${C.line}` }} />
                  <p style={{ color: C.mute, fontSize: 14, margin: '6px 0 0' }}>On a computer? Point your phone&rsquo;s camera here. The text is already written: just press send.</p>
                </div>
              )}
              <p style={{ color: C.mute, fontSize: 14, margin: '12px 0 0' }}>Your agents text back within a minute, and this page updates by itself. The code works for 30 minutes. <button style={{ ...ghost, padding: '2px 10px', fontSize: 13 }} onClick={() => start('sms')}>New code</button></p>
            </>
          ) : (
            <>
              <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '6px 0 14px', fontSize: 14, color: C.mute, lineHeight: 1.45 }}>
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 3 }} />
                <span>{s.consent} <a href="/sms" style={{ color: C.green }}>Details</a> · <a href="/privacy" style={{ color: C.green }}>Privacy</a> · <a href="/terms" style={{ color: C.green }}>Terms</a></span>
              </label>
              <button style={{ ...btn, opacity: agreed ? 1 : 0.45 }} disabled={!agreed} onClick={() => start('sms')}>Connect my phone</button>
              {s.card?.sms && (
                <p style={{ color: C.mute, fontSize: 14, margin: '12px 0 0' }}>
                  Real texts cost 3¢ each, so your club needs a card on file first or your agents can&rsquo;t text you back.{' '}
                  {s.card.url ? <a href={s.card.url} style={{ color: C.green, fontWeight: 800 }}>Add a card</a> : s.card.owner ? null : 'Your club owner can add one.'}
                  {s.telegram ? ' Or use Telegram below: it is free.' : ''}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {s.telegram && (active('telegram') ? lineCard('telegram', line('telegram')!) : (
        <div style={card}>
          <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>Telegram</div>
          <p style={{ color: C.mute, margin: '0 0 12px' }}>Same agents, in the free Telegram app. Works on any phone.</p>
          {join?.channel === 'telegram' ? (
            <>
              <a style={btn} href={join.href} target="_blank" rel="noreferrer">Open Telegram</a>
              <p style={{ color: C.mute, fontSize: 14, margin: '12px 0 0' }}>Tap Start in Telegram. This page updates once it connects.</p>
            </>
          ) : (
            <button style={btn} onClick={() => start('telegram')}>Connect Telegram</button>
          )}
        </div>
      ))}

      <div style={{ ...card, background: 'transparent' }}>
        <div style={{ fontWeight: 900, marginBottom: 6 }}>What to text</div>
        <ul style={{ margin: 0, paddingLeft: 18, color: C.mute, lineHeight: 1.7 }}>
          <li>MENU: what needs you right now</li>
          <li>1, 2, 3…: see one thing from the list, then YES or SKIP</li>
          <li>Anything, in your own words: &ldquo;remind everyone for Friday&rsquo;s clinic&rdquo;</li>
          <li>QUIET / LOUD: morning text off / on</li>
          <li>STOP: end all texts. HELP: help</li>
        </ul>
      </div>
    </>,
  );
}
