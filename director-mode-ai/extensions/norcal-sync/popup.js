const label = { ok: '✅ Synced', logged_out: '⚠️ Log in to NorCal', no_link: '⚠️ No availability link found', error: '❌ Error' };
function show(last) {
  const el = document.getElementById('out');
  if (!last) { el.innerHTML = '<p class="muted">Not synced yet.</p>'; return; }
  el.innerHTML = last.results.map((r) => {
    const c = (r.res && r.res.changes) || [];
    const extra = r.status === 'logged_out' ? ' <a href="https://leagues.ustanorcal.com/login" target="_blank">Log in</a>' : '';
    return `<div class="t"><b>${r.team}</b><br>${label[r.status] || r.status}${extra}<br><span class="muted">${c.length} change${c.length === 1 ? '' : 's'} last time</span></div>`;
  }).join('') + `<p class="muted">Last checked ${new Date(last.at).toLocaleString()}</p>`;
}
chrome.storage.local.get('last').then(({ last }) => show(last));
document.getElementById('go').onclick = async () => {
  document.getElementById('go').textContent = 'Syncing…';
  await chrome.runtime.sendMessage({ type: 'sync-now' });
  const { last } = await chrome.storage.local.get('last'); show(last);
  document.getElementById('go').textContent = 'Sync now';
};
