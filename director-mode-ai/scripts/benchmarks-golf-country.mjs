// Load golf & country club peers from public IRS Form 990 data (ProPublica Nonprofit Explorer API).
// 501(c)(7) only, honors scripts/990-blocklist.json, skips EINs already loaded. Usage: node scripts/benchmarks-golf-country.mjs [maxPagesPerTerm]
import pg from 'pg';
import { readFileSync } from 'fs';

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const u = new URL(env.DATABASE_URL);
const db = new pg.Client({ host: u.hostname, port: u.port || 5432, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1) || 'postgres', ssl: { rejectUnauthorized: false } });
await db.connect();

const PAGES = Number(process.argv[2] || 120);
const TERMS = ['country club', 'golf club', 'golf and country', 'golf & country', 'hunt club', 'field club', 'golf association', 'cricket club', 'polo club'];
const BLOCK = new Set(JSON.parse(readFileSync('scripts/990-blocklist.json', 'utf8')).eins.map(String));
const have = new Set((await db.query('select distinct ein from br_benchmarks')).rows.map((r) => r.ein));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { 'user-agent': 'ClubMode-benchmarks/1.0' };
// Only clubs whose name says golf/country: "hunt club" etc. are kept only when the name also says golf or country.
const isGolfCountry = (n) => /golf|country club|\bc\.?\s?c\.?\b|links/i.test(n) && !/foundation|scholarship|caddie|booster|auxiliary|women'?s golf assoc|men'?s golf assoc|seniors? golf|junior golf|alumni/i.test(n);

const seen = new Map();
for (const t of TERMS) {
  for (let page = 0; page < PAGES; page++) {
    const url = `https://projects.propublica.org/nonprofits/api/v2/search.json?q=${encodeURIComponent(t)}&c_code%5Bid%5D=7&page=${page}`;
    const r = await fetch(url, { headers: UA });
    if (!r.ok) { console.log('search fail', t, page, r.status); await sleep(3000); if (r.status === 429) { page--; continue; } break; }
    const d = await r.json();
    for (const o of d.organizations ?? []) {
      const e = String(o.ein);
      if (!seen.has(e) && !have.has(e) && !BLOCK.has(e) && isGolfCountry(o.name ?? '')) seen.set(e, o);
    }
    if (page + 1 >= (d.num_pages ?? 1)) break;
    await sleep(300);
  }
  console.log(t, '-> candidates', seen.size);
}

let saved = 0, clubs = 0, n = 0;
for (const [ein, o] of seen) {
  n++;
  try {
    const r = await fetch(`https://projects.propublica.org/nonprofits/api/v2/organizations/${ein}.json`, { headers: UA });
    if (r.status === 429) { await sleep(10000); continue; }
    if (!r.ok) { await sleep(500); continue; }
    const d = await r.json();
    const org = d.organization ?? {};
    if (Number(org.subsection_code) !== 7) continue;
    let any = false;
    for (const f of (d.filings_with_data ?? []).slice(0, 3)) {
      if (!f.totrevenue || f.totrevenue < 250000) continue; // tiny associations aren't clubs with a clubhouse
      await db.query(
        `insert into br_benchmarks (ein, tax_year, name, city, state, club_type, revenue, expenses, assets, liabilities, net_assets, program_revenue, investment_income, salaries, payroll_tax, mortgage, filing_url, fetched_at)
         values ($1,$2,$3,$4,$5,'golf_country',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now())
         on conflict (ein, tax_year) do nothing`,
        [ein, f.tax_prd_yr, org.name ?? o.name, org.city ?? o.city, org.state ?? o.state, f.totrevenue, f.totfuncexpns, f.totassetsend, f.totliabend, f.totnetassetend, f.totprgmrevnue, f.invstmntinc, (f.othrsalwages ?? 0) + (f.compnsatncurrofcr ?? 0), f.payrolltx, f.secrdmrtgsend, f.pdf_url ?? null],
      );
      saved++; any = true;
    }
    if (any) clubs++;
  } catch (e) { console.log('err', ein, e.message); }
  if (n % 100 === 0) console.log('checked', n, '/', seen.size, 'clubs', clubs, 'filings', saved);
  await sleep(250);
}
console.log('done. clubs added:', clubs, 'filings:', saved);
await db.end();
