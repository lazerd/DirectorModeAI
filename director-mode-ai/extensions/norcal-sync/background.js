/*
 * Every hour while Chrome is open: open each team's NorCal page with the captain's own
 * login, follow its "Player Availability" link, and send that page to CaptainMode.
 * The password never leaves Chrome; ClubMode only ever sees the page.
 */
importScripts('config.js');
const BASE = 'https://leagues.ustanorcal.com/';
const CFG = self.NORCAL_SYNC_CONFIG;

chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create('sync', { periodInMinutes: 60 }); syncAll('install'); });
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create('sync', { periodInMinutes: 60 }); syncAll('startup'); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'sync') syncAll('hourly'); });
chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg && msg.type === 'sync-now') { syncAll('manual').then(reply); return true; }
  if (msg && msg.type === 'page' && msg.html) { sendPage(msg.url, msg.html).then(reply); return true; }
});

const loggedOut = (html) => /must be logged in/i.test(html) && !/log\s*out|sign\s*out/i.test(html);

/** The href of the "Player Availability" link on a team page, made absolute. */
function availabilityUrl(teamHtml) {
  const re = /<a\b[^>]*href\s*=\s*["']([^"'#][^"']*)["'][^>]*>\s*(?:<[^>]+>\s*)*Player Availability/i;
  const m = teamHtml.match(re);
  if (m && !/^javascript:/i.test(m[1])) return new URL(m[1].replace(/&amp;/g, '&'), BASE).toString();
  // Some pages open it from an onclick: window.open('xxx.asp?...')
  const o = teamHtml.match(/(?:open|location(?:\.href)?\s*=)\s*\(?\s*["']([^"']*avail[^"']*)["']/i);
  return o ? new URL(o[1].replace(/&amp;/g, '&'), BASE).toString() : null;
}

async function post(team, url, html) {
  const r = await fetch(CFG.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: team.token, source_team_id: team.source_team_id, url, html }),
  });
  return r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
}

async function syncTeam(team) {
  const teamRes = await fetch(`${BASE}teaminfo.asp?id=${encodeURIComponent(team.source_team_id)}`, { credentials: 'include' });
  const teamHtml = await teamRes.text();
  if (loggedOut(teamHtml)) return { team: team.name, status: 'logged_out' };
  const url = availabilityUrl(teamHtml);
  if (!url) {
    // Logged in but no link we recognize: send the team page so ClubMode can see why.
    const res = await post(team, teamRes.url, teamHtml);
    return { team: team.name, status: 'no_link', res };
  }
  const av = await fetch(url, { credentials: 'include' });
  const html = await av.text();
  if (loggedOut(html)) return { team: team.name, status: 'logged_out' };
  const res = await post(team, url, html);
  return { team: team.name, status: res.ok ? 'ok' : 'error', res };
}

async function syncAll(why) {
  const results = [];
  for (const team of CFG.teams) {
    try { results.push(await syncTeam(team)); } catch (e) { results.push({ team: team.name, status: 'error', res: { error: String(e) } }); }
  }
  const at = new Date().toISOString();
  await chrome.storage.local.set({ last: { at, why, results } });
  const out = results.some((r) => r.status === 'logged_out');
  chrome.action.setBadgeText({ text: out ? '!' : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
  if (out) {
    const { warnedAt } = await chrome.storage.local.get('warnedAt');
    // At most one nudge a day.
    if (!warnedAt || Date.now() - warnedAt > 20 * 3600 * 1000) {
      chrome.notifications.create('login', { type: 'basic', iconUrl: 'icon128.png', title: 'CaptainMode sync paused', message: 'Log in to USTA NorCal (leagues.ustanorcal.com) so availability keeps syncing.' });
      await chrome.storage.local.set({ warnedAt: Date.now() });
    }
  }
  const changes = results.flatMap((r) => (r.res && r.res.changes) || []);
  if (changes.length) {
    chrome.notifications.create('changes-' + at, { type: 'basic', iconUrl: 'icon128.png', title: `${changes.length} availability change${changes.length === 1 ? '' : 's'} synced`, message: changes.slice(0, 4).map((c) => `${c.player} ${c.date}: ${c.to}`).join('\n') });
  }
  return results;
}

/** A page the captain opened herself (content.js): send it if it's an availability page. */
async function sendPage(url, html) {
  const team = CFG.teams.find((t) => url.includes(t.source_team_id) || html.includes(`id=${t.source_team_id}`));
  if (!team || !/availab/i.test(url + html.slice(0, 5000))) return { skipped: true };
  return post(team, url, html);
}
