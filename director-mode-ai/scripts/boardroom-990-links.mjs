// Backfill br_benchmarks.filing_url: the link to the exact Form 990 a benchmark row was read from
// (ProPublica's PDF of that return). Rows ProPublica has no PDF for keep a null link, and the page
// falls back to the club's ProPublica page and says so.
// Usage: node scripts/boardroom-990-links.mjs [--all]   (default: only rows with no link yet)
import pg from 'pg';
import { readFileSync } from 'fs';

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const u = new URL(env.DATABASE_URL);
const db = new pg.Client({ host: u.hostname, port: u.port || 5432, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1) || 'postgres', ssl: { rejectUnauthorized: false } });
await db.connect();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { 'user-agent': 'benchmarks-client/1.0' };

const all = process.argv.includes('--all');
const { rows } = await db.query(`select ein, array_agg(tax_year) years from br_benchmarks ${all ? '' : 'where filing_url is null'} group by ein order by ein`);
console.log('clubs to check', rows.length);
let n = 0, linked = 0;
for (const r of rows) {
  n++;
  try {
    const res = await fetch(`https://projects.propublica.org/nonprofits/api/v2/organizations/${r.ein}.json`, { headers: UA });
    if (res.status === 429) { await sleep(5000); continue; }
    if (!res.ok) { await sleep(500); continue; }
    const d = await res.json();
    for (const y of r.years) {
      const f = (d.filings_with_data ?? []).find((x) => Number(x.tax_prd_yr) === Number(y) && x.pdf_url);
      if (!f) continue;
      await db.query('update br_benchmarks set filing_url = $1 where ein = $2 and tax_year = $3', [f.pdf_url, r.ein, y]);
      linked++;
    }
  } catch (e) { console.log('err', r.ein, e.message); }
  if (n % 100 === 0) console.log('clubs', n, 'filings linked', linked);
  await sleep(300);
}
console.log('done. clubs', n, 'filings linked', linked);
await db.end();
