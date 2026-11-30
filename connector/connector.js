/**
 * ClubMode Connector (11/29/26): the small program a club installs on its office computer so its
 * ClubMode staff can work inside the club's own software (TopDog, ClubSpot, Clubessential...)
 * when the director texts "charge this lesson", "book these courts", "bill the camp".
 *
 * How it works:
 *  - First run: asks ClubMode for a pairing code and shows it in a small page in the browser
 *    (http://127.0.0.1:47321). The director texts "CONNECT 123456" to their staff line. Paired.
 *  - The director logs in to each club website once in the windows it opens; logins are kept in
 *    this computer's own browser profiles (never sent to ClubMode).
 *  - Then it quietly asks ClubMode for work every few seconds, does it here, and reports back.
 *    Anything that charges or books was already previewed by text and approved with YES.
 *  - Pause stops all work. Everything it does is listed on the page and in log.txt.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const VERSION = '0.1.1';
const BASE = process.env.CLUBMODE_URL || 'https://clubmode.ai';
const PORT = Number(process.env.CONNECTOR_PORT || 47321);
const DATA = process.env.CONNECTOR_DATA || path.join(process.env.LOCALAPPDATA || os.homedir(), 'ClubMode Connector');
fs.mkdirSync(DATA, { recursive: true });
const CFG = path.join(DATA, 'config.json');
const LOGF = path.join(DATA, 'log.txt');

// The club software it knows how to open. Clubessential Office is a desktop program: v1 hands it
// a ready import file (Member Charge Wizard > Import from CSV > Post Batch).
const SITES = {
  topdog: { label: 'TopDog', url: 'https://www.topdoglive.com/' },
  clubspot: { label: 'ClubSpot', url: 'https://theclubspot.com/login' },
};
const KINDS = ['connector_status', 'connector_site_check', 'clubessential_import'];

let cfg = load();
const recent = [];
let state = { pairing: null, error: null, busy: null, lastPoll: null };

function load() { try { return JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch { return { key: null, club: null, paused: false, sites: {} }; } }
function save() { fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2)); }
function log(...a) {
  const line = `[${new Date().toLocaleString()}] ${a.join(' ')}`;
  console.log(line);
  try {
    // Keep the log small: past 2 MB the old one is kept once as log.old.txt and a new one starts.
    if (fs.existsSync(LOGF) && fs.statSync(LOGF).size > 2_000_000) fs.renameSync(LOGF, path.join(DATA, 'log.old.txt'));
    fs.appendFileSync(LOGF, line + '\n');
  } catch {}
}
const knownSite = (site) => typeof site === 'string' && Object.prototype.hasOwnProperty.call(SITES, site);
function remember(kind, ok, text) { recent.unshift({ at: new Date().toLocaleString(), kind, ok, text: String(text || '').slice(0, 200) }); recent.length = Math.min(recent.length, 20); }

async function api(method, p, body, key = cfg.key) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `ClubMode said ${r.status}`); e.status = r.status; throw e; }
  return j;
}

// ------------------------------------------------------------------ browser (the club's own logins)
function browserChannel() {
  const chrome = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  return chrome.some((f) => fs.existsSync(f)) ? 'chrome' : 'msedge'; // Edge is on every Windows PC
}
async function openSite(site, { headless = true } = {}) {
  const { chromium } = require('playwright-core');
  const ctx = await chromium.launchPersistentContext(path.join(DATA, 'profiles', site), { channel: browserChannel(), headless, viewport: headless ? { width: 1400, height: 900 } : null });
  const page = ctx.pages()[0] || (await ctx.newPage());
  return { ctx, page };
}
/** Visible window so the director logs in once. Closing the window finishes it. */
async function loginWindow(site) {
  if (!knownSite(site)) throw new Error('unknown site');
  const s = SITES[site];
  const { ctx, page } = await openSite(site, { headless: false });
  // Remember the last page they were on (their own club's admin page, e.g. belvedere.topdoglive.com/...):
  // that is where the checks and the work start, and where a lost login shows.
  let last = null;
  const watch = (p) => p.on('framenavigated', (f) => { if (f === p.mainFrame() && /^https:/.test(f.url()) && !/login|sign[\s-]?in|logout/i.test(f.url())) last = f.url(); });
  watch(page); ctx.on('page', watch);
  await page.goto(cfg.sites?.[site]?.url || s.url).catch(() => {});
  await new Promise((res) => ctx.on('close', res));
  cfg.sites = { ...(cfg.sites || {}), [site]: { ...(cfg.sites?.[site] || {}), ...(last ? { url: last } : {}), loggedInAt: new Date().toISOString() } };
  save();
  log('login window closed:', site);
}

// ------------------------------------------------------------------ jobs
const HANDLERS = {
  async connector_status() {
    return { version: VERSION, host: os.hostname(), sites: cfg.sites || {}, paused: !!cfg.paused, text: `Club computer ${os.hostname()} is on (Connector ${VERSION}). Logged in: ${Object.keys(cfg.sites || {}).map((k) => SITES[k]?.label || k).join(', ') || 'nothing yet'}.` };
  },
  // Is the saved login still good? Opens the site invisibly and reports where it landed.
  async connector_site_check({ site }) {
    if (!knownSite(site)) throw new Error(`I don't know ${String(site).slice(0, 40)} yet.`);
    if (!cfg.sites?.[site]?.url) return { signedOut: true, text: `Nobody has logged in to ${SITES[site].label} on the club computer yet. Open the ClubMode Connector there and click "Log in to ${SITES[site].label}".` };
    const { ctx, page } = await openSite(site);
    try {
      await page.goto(cfg.sites[site].url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(3000);
      const url = page.url(), title = await page.title();
      const signedOut = /login|sign[\s-]?in/i.test(url + ' ' + title);
      return { url, title, signedOut, text: signedOut ? `${SITES[site].label} is signed out on the club computer. Open the ClubMode Connector there and click "Log in to ${SITES[site].label}".` : `${SITES[site].label} is signed in (${title}).` };
    } finally { await ctx.close().catch(() => {}); }
  },
  // Clubessential Office: a charge batch as its import file, saved on the desktop and shown.
  async clubessential_import({ filename, csv, summary }) {
    if (!csv || typeof csv !== 'string') throw new Error('No charges in the file.');
    if (csv.length > 5_000_000) throw new Error('That charge file is too big.');
    const dir = path.join(os.homedir(), 'Desktop', 'ClubMode Imports');
    fs.mkdirSync(dir, { recursive: true });
    // Never replace a file that is already there (it may not have been imported yet): add -2, -3...
    const base = importName(filename);
    let name = base + '.csv', file = path.join(dir, name);
    for (let n = 2; ; n++) {
      try { fs.writeFileSync(file, csv, { flag: 'wx' }); break; }
      catch (e) { if (e.code !== 'EEXIST' || n > 200) throw e; name = `${base}-${n}.csv`; file = path.join(dir, name); }
    }
    execFile('explorer.exe', ['/select,', file]);
    return { file, text: `Saved ${name} on the club computer (Desktop > ClubMode Imports)${summary ? `: ${String(summary).slice(0, 300)}` : ''}. In Clubessential: Membership > Member Charges > Member Charge Wizard > Import from CSV, pick that file, check the preview, Post Batch.` };
  },
};

/** A charge file's name: only ever a .csv, only ever inside the ClubMode Imports folder. */
function importName(filename) {
  let base = String(filename || '').replace(/\.csv$/i, '').replace(/[^\w -]/g, '_').replace(/^[_ -]+/, '').trim().slice(0, 80);
  if (!base || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = `charges-${new Date().toISOString().slice(0, 10)}`;
  return base;
}

/** Tell ClubMode how a job went. Tries for about two minutes; a repeat is harmless (ClubMode takes the first report only). */
async function report(body) {
  for (let i = 0; ; i++) {
    try { return await api('POST', '/api/bridge/done', body); }
    catch (e) { if (e.status === 401 || i >= 5) throw e; await sleep(2000 * (i + 1) ** 2); }
  }
}

async function pollOnce() {
  if (!cfg.key || !cfg.club || cfg.paused) return false;
  const { job } = await api('POST', '/api/bridge/next', { host: os.hostname(), v: VERSION, kinds: KINDS });
  state.lastPoll = new Date();
  if (!job) return false;
  state.busy = job.kind;
  log('job', job.kind, job.id);
  try {
    // Do the work, then report it. The two are kept apart on purpose: work that succeeded is never
    // reported as failed just because the report could not be sent (that invites doing it twice).
    let result = null, failure = null;
    try {
      const h = Object.prototype.hasOwnProperty.call(HANDLERS, job.kind) ? HANDLERS[job.kind] : null;
      if (!h) throw new Error(`This computer can't do ${String(job.kind).slice(0, 40)} yet.`);
      result = (await h(job.input && typeof job.input === 'object' ? job.input : {})) || {};
    } catch (e) { failure = (e && e.message) || 'failed'; }
    remember(job.kind, !failure, failure || result.text);
    log(failure ? 'failed' : 'done', job.id, String(failure || result.text || '').slice(0, 160));
    try { await report(failure ? { id: job.id, ok: false, error: failure } : { id: job.id, ok: true, result }); }
    catch (e) { log('could not tell ClubMode about', job.id, '(' + e.message + ')'); if (e.status === 401) throw e; }
  } finally { state.busy = null; }
  return true;
}

async function pairLoop() {
  while (!cfg.club) {
    try {
      if (!cfg.key || !state.pairing || state.pairing.expiresAt < Date.now()) {
        const r = await api('POST', '/api/bridge/pair', { host: os.hostname(), kinds: KINDS }, null);
        cfg.key = r.key; save();
        state.pairing = { code: r.code, textTo: r.textTo, expiresAt: Date.now() + (r.expiresMinutes || 30) * 60000 - 60000 };
        log('showing a new pairing code');
      }
      const s = await api('GET', '/api/bridge/pair');
      if (s.paired) { cfg.club = s.club; save(); state.pairing = null; log('paired with', s.club); break; }
      if (s.expired || s.revoked) state.pairing = null;
      state.error = null;
    } catch (e) { state.error = `Can't reach ClubMode (${e.message}). Check the internet connection.`; }
    await sleep(4000);
  }
}

async function workLoop() {
  for (;;) {
    let busy = false;
    try { busy = await pollOnce(); state.error = null; }
    catch (e) {
      if (e.status === 401) { log('key no longer accepted: pairing again'); cfg = { ...cfg, key: null, club: null }; save(); await pairLoop(); continue; }
      state.error = `Can't reach ClubMode (${e.message}).`;
    }
    await sleep(busy ? 500 : 5000);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ the little page
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const phone = (n) => String(n || '').replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
// The page is for the person at this computer only. Every button carries this token (new each
// start), so no website or other page can press Pause or open a login window behind their back.
const TOKEN = crypto.randomBytes(18).toString('base64url');
const LOCAL = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
function page() {
  const p = state.pairing;
  const body = !cfg.club
    ? `<h1>Connect this computer</h1>
       ${p ? `<p class="big">From your phone, text<br><b>CONNECT ${esc(p.code)}</b><br>to <b>${esc(phone(p.textTo))}</b></p>
       <p class="dim">Use the phone you text your ClubMode staff from. This page updates by itself.</p>` : '<p>Getting a code...</p>'}`
    : `<h1>Connected: ${esc(cfg.club)}</h1>
       <p class="dim">This computer does your staff's work in your club software. Keep it on. ${cfg.paused ? '<b>Paused.</b>' : state.busy ? `Working on: ${esc(state.busy)}` : 'Waiting for work.'}</p>
       <h2>Log in once to each club website</h2>
       ${Object.entries(SITES).map(([k, s]) => `<form method="post" action="/login/${k}?t=${TOKEN}"><button>Log in to ${esc(s.label)}</button> <span class="dim">${cfg.sites?.[k]?.loggedInAt ? 'done ' + new Date(cfg.sites[k].loggedInAt).toLocaleDateString() : ''}</span></form>`).join('')}
       <p class="dim">A window opens. Log in like you normally do, then close that window.<br>Clubessential: nothing to log in to. Charge files land in Desktop &gt; ClubMode Imports.</p>
       <form method="post" action="/${cfg.paused ? 'resume' : 'pause'}?t=${TOKEN}"><button>${cfg.paused ? 'Resume' : 'Pause'}</button></form>
       <h2>Recent work</h2>
       ${recent.length ? `<ul>${recent.map((r) => `<li>${r.ok ? '' : '⚠️ '}${esc(r.at)}: ${esc(r.text || r.kind)}</li>`).join('')}</ul>` : '<p class="dim">Nothing yet.</p>'}`;
  return `<!doctype html><meta charset="utf-8"><title>ClubMode Connector</title><meta name="viewport" content="width=device-width">
<style>body{font:16px system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#1a1a1a}h1{font-size:24px}h2{font-size:17px;margin-top:28px}
.big{font-size:22px;line-height:1.5;background:#f3f6f1;border-radius:12px;padding:20px;text-align:center}.dim{color:#666;font-size:14px}
button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #bbb;background:#fff;cursor:pointer;margin:4px 0}.err{color:#b00}li{margin:4px 0;font-size:14px}</style>
${state.error ? `<p class="err">${esc(state.error)}</p>` : ''}${body}<p class="dim" style="margin-top:40px">ClubMode Connector ${VERSION} · ${esc(os.hostname())}</p>
<script>setTimeout(()=>location.reload(), ${cfg.club ? 8000 : 3000})</script>`;
}

function serve() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const deny = (code) => { res.writeHead(code, { 'content-type': 'text/plain' }); res.end('Not allowed'); };
      const done = () => { res.writeHead(303, { location: '/' }); res.end(); };
      req.resume();
      // Only this computer's own browser, asking for this page by its own address. A website that
      // points its name at 127.0.0.1 arrives with its own name in Host and is turned away.
      if (!LOCAL.includes(String(req.headers.host || '').toLowerCase())) return deny(403);
      let u; try { u = new URL(req.url, `http://${LOCAL[0]}`); } catch { return deny(400); }
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin && !LOCAL.some((h) => origin === `http://${h}`)) return deny(403);
        const t = Buffer.from(String(u.searchParams.get('t') || '')), want = Buffer.from(TOKEN);
        if (t.length !== want.length || !crypto.timingSafeEqual(t, want)) return deny(403);
        if (u.pathname.startsWith('/login/')) {
          const site = u.pathname.slice(7);
          if (!knownSite(site)) return deny(404);
          loginWindow(site).catch((e) => log('login failed', site, e.message)); return done();
        }
        if (u.pathname === '/pause' || u.pathname === '/resume') { cfg.paused = u.pathname === '/pause'; save(); log(cfg.paused ? 'paused' : 'resumed'); return done(); }
        return deny(404);
      }
      if (req.method !== 'GET' || u.pathname !== '/') return deny(404);
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      });
      res.end(page());
    });
    srv.on('error', reject);
    srv.listen(PORT, '127.0.0.1', resolve);
  });
}
const openPage = () => spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORT}/`], { detached: true, stdio: 'ignore' }).unref();

module.exports = { serve, importName, knownSite, TOKEN };
if (require.main === module) (async () => {
  try { await serve(); }
  catch (e) { if (e.code === 'EADDRINUSE') { openPage(); return; } throw e; } // already running: just show it
  log('ClubMode Connector', VERSION, 'started on', os.hostname());
  if (!cfg.club || process.argv.includes('--show')) openPage();
  if (!cfg.club) await pairLoop();
  await workLoop();
})().catch((e) => { log('crashed:', e.stack || e.message); process.exit(1); });
