// Self-check of the connector's local page and file naming: node selfcheck.js. No browser, no calls to ClubMode, nothing installed.
const path = require('path'), http = require('http'), fs = require('fs'), assert = require('assert');
process.env.CONNECTOR_DATA = path.join(require('os').tmpdir(), 'clubmode-connector-selfcheck');
process.env.CONNECTOR_PORT = '47399';
const c = require('./connector.js');
const req = (method, p, headers = {}) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port: 47399, path: p, method, headers }, (x) => { let b = ''; x.on('data', (d) => (b += d)); x.on('end', () => res({ status: x.statusCode, body: b, headers: x.headers })); });
  r.on('error', rej); r.end();
});
(async () => {
  await c.serve();
  const ok = { host: '127.0.0.1:47399' };
  let r = await req('GET', '/', ok);
  assert.equal(r.status, 200); assert.ok(r.body.includes('ClubMode Connector')); assert.equal(r.headers['x-frame-options'], 'DENY');
  assert.equal((await req('GET', '/', { host: 'localhost:47399' })).status, 200);
  assert.equal((await req('GET', '/', { host: 'evil.example:47399' })).status, 403, 'rebinding host refused');
  assert.equal((await req('GET', '/', { host: '127.0.0.1.evil.example' })).status, 403);
  assert.equal((await req('GET', '/config.json', ok)).status, 404);
  assert.equal((await req('POST', '/pause', ok)).status, 403, 'no token');
  assert.equal((await req('POST', '/pause?t=wrong', ok)).status, 403, 'wrong token');
  assert.equal((await req('POST', `/pause?t=${c.TOKEN}`, { ...ok, origin: 'https://evil.example' })).status, 403, 'cross-site origin');
  assert.equal((await req('POST', `/pause?t=${c.TOKEN}`, { host: 'evil.example' })).status, 403);
  assert.equal((await req('POST', '/login/topdog', ok)).status, 403, 'login without token');
  assert.equal((await req('POST', `/login/constructor?t=${c.TOKEN}`, ok)).status, 404, 'unknown site');
  assert.equal((await req('POST', `/login/..%2f..%2fx?t=${c.TOKEN}`, ok)).status, 404);
  const cfgFile = path.join(process.env.CONNECTOR_DATA, 'config.json');
  assert.ok(!fs.existsSync(cfgFile), 'nothing above changed the saved settings');
  r = await req('POST', `/pause?t=${c.TOKEN}`, { ...ok, origin: 'http://127.0.0.1:47399' });
  assert.equal(r.status, 303); assert.equal(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).paused, true);
  await req('POST', `/pause?t=${c.TOKEN}`, ok);
  assert.equal(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).paused, true, 'pause twice stays paused');
  await req('POST', `/resume?t=${c.TOKEN}`, ok);
  assert.equal(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).paused, false);

  assert.equal(c.importName('Lessons Nov 29.csv'), 'Lessons Nov 29');
  assert.equal(c.importName('..\\..\\Startup\\run.bat'), 'Startup_run_bat');
  assert.equal(c.importName('../../x.exe'), 'x_exe');
  assert.equal(c.importName('charges.csv.lnk'), 'charges_csv_lnk');
  assert.match(c.importName('CON'), /^charges-\d{4}-\d\d-\d\d$/);
  assert.match(c.importName(''), /^charges-/);
  assert.match(c.importName('..'), /^charges-/);
  for (const n of ['a/b', 'a\\b', 'C:\\x', '.hidden', 'x.csv.csv']) assert.ok(!/[\\/:.]/.test(c.importName(n)), n);
  assert.equal(c.knownSite('topdog'), true); assert.equal(c.knownSite('__proto__'), false); assert.equal(c.knownSite('toString'), false);
  fs.rmSync(process.env.CONNECTOR_DATA, { recursive: true, force: true });
  console.log('connector self-check: all passed');
  process.exit(0);
})().catch((e) => { console.error('SELF-CHECK FAILED:', e.message); process.exit(1); });
