// Seed Boardroom peer benchmarks from public IRS Form 990 data (ProPublica Nonprofit Explorer API).
// 501(c)(7) social clubs only. Usage: node scripts/boardroom-990.mjs [maxOrgs]   or   node scripts/boardroom-990.mjs ein:123456789,987654321
import pg from 'pg';
import { readFileSync } from 'fs';

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const u = new URL(env.DATABASE_URL);
const db = new pg.Client({ host: u.hostname, port: u.port || 5432, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1) || 'postgres', ssl: { rejectUnauthorized: false } });
await db.connect();

const ONLY = (process.argv[2] ?? '').startsWith('ein:') ? process.argv[2].slice(4).split(',').map((x) => x.replace(/\D/g, '')) : null;
const MAX = ONLY ? ONLY.length : Number(process.argv[2] || 900);
const TERMS = ['swim tennis', 'swim club', 'tennis club', 'racquet club', 'recreation association', 'recreational association', 'aquatic club', 'swim and racquet', 'pool association', 'country club', 'yacht club', 'golf club', 'athletic club', 'beach club', 'tennis association'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { 'user-agent': 'ClubMode-benchmarks/1.0' };

function classify(name) {
  const n = name.toLowerCase();
  if (/\bnud(e|ist)|naturist/.test(n)) return 'other'; // "recreation" in a naturist club's name isn't a swim club
  if (/yacht|sailing|boat|marina/.test(n)) return 'yacht';
  if (/golf|country club|\bcc\b|links/.test(n)) return 'golf_country';
  if (/swim|aquatic|pool/.test(n) && /tennis|racquet/.test(n)) return 'swim_tennis';
  if (/swim|aquatic|pool|recreation|rec assn|recreational/.test(n)) return 'swim_tennis';
  if (/tennis|racquet|pickleball/.test(n)) return 'tennis';
  if (/athletic|city club|university club/.test(n)) return 'athletic';
  return 'other';
}

const seen = new Map((ONLY ?? []).map((e) => [Number(e), {}]));
for (const t of ONLY ? [] : TERMS) {
  for (let page = 0; page < 8 && seen.size < MAX; page++) {
    const url = `https://projects.propublica.org/nonprofits/api/v2/search.json?q=${encodeURIComponent(t)}&c_code%5Bid%5D=7&page=${page}`;
    const r = await fetch(url, { headers: UA });
    if (!r.ok) { console.log('search fail', t, page, r.status); break; }
    const d = await r.json();
    for (const o of d.organizations ?? []) if (!seen.has(o.ein)) seen.set(o.ein, o);
    if (page + 1 >= (d.num_pages ?? 1)) break;
    await sleep(400);
  }
  console.log(t, '→ total orgs', seen.size);
}

let saved = 0, n = 0;
for (const [ein, o] of seen) {
  if (n++ >= MAX) break;
  try {
    const r = await fetch(`https://projects.propublica.org/nonprofits/api/v2/organizations/${ein}.json`, { headers: UA });
    if (!r.ok) { await sleep(800); continue; }
    const d = await r.json();
    const org = d.organization ?? {};
    if (Number(org.subsection_code) !== 7) continue;
    const type = classify(org.name ?? o.name ?? '');
    for (const f of (d.filings_with_data ?? []).slice(0, 3)) {
      if (!f.totrevenue) continue;
      await db.query(
        `insert into br_benchmarks (ein, tax_year, name, city, state, club_type, revenue, expenses, assets, liabilities, net_assets, program_revenue, investment_income, salaries, payroll_tax, mortgage, filing_url, fetched_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
         on conflict (ein, tax_year) do update set revenue=excluded.revenue, expenses=excluded.expenses, assets=excluded.assets, liabilities=excluded.liabilities, net_assets=excluded.net_assets, program_revenue=excluded.program_revenue, investment_income=excluded.investment_income, salaries=excluded.salaries, payroll_tax=excluded.payroll_tax, mortgage=excluded.mortgage, filing_url=coalesce(excluded.filing_url, br_benchmarks.filing_url), club_type=excluded.club_type, fetched_at=now()`,
        [String(ein), f.tax_prd_yr, org.name ?? o.name, org.city ?? o.city, org.state ?? o.state, type, f.totrevenue, f.totfuncexpns, f.totassetsend, f.totliabend, f.totnetassetend, f.totprgmrevnue, f.invstmntinc, (f.othrsalwages ?? 0) + (f.compnsatncurrofcr ?? 0), f.payrolltx, f.secrdmrtgsend, f.pdf_url ?? null],
      );
      saved++;
    }
  } catch (e) { console.log('err', ein, e.message); }
  if (n % 50 === 0) console.log('orgs', n, 'filings saved', saved);
  await sleep(350);
}
console.log('done. filings saved:', saved);
await db.end();
