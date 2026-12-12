// Ask the Club eval: runs the 100-question bank against the fictional Oak Valley demo board and grades it.
// Run live (calls the Claude API, ~5¢ a question): npx tsx scripts/boardroom-eval.ts [idPrefix|id,id,...]
// Free mode, no API calls:
//   npx tsx scripts/boardroom-eval.ts dump [filter]    writes eval-work/ (the prompt + each question's sources)
//   ...someone answers each eval-work/q/<id>.json into eval-work/answers/<id>.json ({answer,status,citations})
//   npx tsx scripts/boardroom-eval.ts grade [filter]   verifies quotes and grades those answers
// Writes boardroom-eval-report.json.
import { readFileSync, writeFileSync } from 'fs';
import Module from 'module';
import path from 'path';
// 'server-only' is a Next.js marker; outside Next it is a no-op.
const M: any = Module;
const orig = M._resolveFilename;
const NOOP = path.resolve('scripts/lib/noop.cjs');
M._resolveFilename = function (req: string, ...rest: any[]) { return req === 'server-only' ? NOOP : orig.call(this, req, ...rest); };
for (const l of readFileSync('.env.local', 'utf8').split('\n')) { const i = l.indexOf('='); if (i < 1) continue; process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, ''); }

const PERSONA: Record<string, string> = { treasurer: 'morgan.ellis@example.com', president: 'pat.rivera@example.com', director: 'riley.chen@example.com', gm: 'chris.walker@example.com' };

(async () => {
  const { BANK } = await import('../src/lib/boardroom/eval/bank');
  const { sessionForEmail } = await import('../src/lib/boardroom/access');
  const { askTheClub } = await import('../src/lib/boardroom/ask');
  const { SYSTEM, gatherSources } = await import('../src/lib/boardroom/ask');
  const { verifyQuotes } = await import('../src/lib/boardroom/quotes');
  const { lawNotes } = await import('../src/lib/boardroom/law');
  const fs = await import('fs');
  const mode = ['dump', 'grade'].includes(process.argv[2]) ? process.argv[2] : 'live';
  const filter = mode === 'live' ? process.argv[2] : process.argv[3];
  const W = 'eval-work';
  const cases = BANK.filter((c) => !filter || filter.split(',').some((f) => c.id === f || c.id.startsWith(f)));
  const sessions: Record<string, any> = {};
  const results: any[] = [];
  let cost = 0;
  if (mode === 'dump') {
    fs.mkdirSync(`${W}/q`, { recursive: true }); fs.mkdirSync(`${W}/answers`, { recursive: true });
    let wroteDocs = false;
    for (const c of cases) {
      const who = c.as ?? 'director';
      sessions[who] ??= await sessionForEmail(PERSONA[who], 'oak-valley-demo');
      const s = sessions[who];
      const { sources: src } = await gatherSources(s, c.q);
      const fmt = (xs: any[]) => xs.map((x) => `[${x.id}] ${x.label}\n${x.text}`).join('\n\n---\n\n');
      if (!wroteDocs) {
        fs.writeFileSync(`${W}/system.txt`, SYSTEM);
        fs.writeFileSync(`${W}/governing-documents.txt`, `Club: ${s.org.name} (${s.org.legal_name ?? ''}, ${s.org.entity_form}, ${s.org.state}, ${s.org.tax_status}).\nBackground on the governing law (general guidance, not a source you can quote): ${lawNotes(s.org)}\n\nSOURCES (governing documents):\n${fmt(src.filter((x) => x.kind === 'bylaws'))}`);
        wroteDocs = true;
      }
      fs.writeFileSync(`${W}/q/${c.id}.json`, JSON.stringify({ id: c.id, asker: who, question: c.q, today: new Date().toISOString().slice(0, 10), more_sources: fmt(src.filter((x) => x.kind !== 'bylaws')) }, null, 1));
      fs.writeFileSync(`${W}/q/${c.id}.sources.json`, JSON.stringify(src));
      process.stdout.write('.');
    }
    console.log(`\nWrote ${cases.length} questions to ${W}/q`);
    process.exit(0);
  }
  const run = async (c: (typeof BANK)[number]) => {
    const who = c.as ?? 'director';
    let a: any;
    const t0 = Date.now();
    if (mode === 'grade') {
      // Same checks askTheClub applies to a model reply: quotes must be verbatim, or status drops.
      const src = JSON.parse(fs.readFileSync(`${W}/q/${c.id}.sources.json`, 'utf8'));
      let raw: any;
      try { raw = JSON.parse(fs.readFileSync(`${W}/answers/${c.id}.json`, 'utf8')); } catch { raw = { answer: 'NO ANSWER FILE', status: 'missing', citations: [] }; }
      const claims = (raw.citations ?? []).filter((x: any) => x && x.source_id && x.quote);
      const { ok, rejected } = verifyQuotes(claims, src.map((x: any) => ({ id: x.id, text: x.text })));
      const warnings: string[] = [];
      let status = raw.status;
      if (rejected.length) { warnings.push(`${rejected.length} quotation(s) couldn’t be matched`); if (status === 'supported') status = 'partial'; }
      if (status === 'supported' && !ok.length) status = 'partial';
      const byId = new Map(src.map((x: any) => [x.id, x]));
      a = { answer: String(raw.answer ?? '').replace(/\[S\d+\]/g, ''), status, warnings, costMicro: 0, citations: ok.map((x: any) => ({ ...x, label: (byId.get(x.source_id) as any)?.label })) };
    } else {
      sessions[who] ??= await sessionForEmail(PERSONA[who], 'oak-valley-demo');
      // Hard spending stop for live runs (EVAL_MAX_USD, default $1).
      if (cost / 1e6 > Number(process.env.EVAL_MAX_USD ?? 1)) { results.push({ id: c.id, cat: c.cat, as: who, q: c.q, pass: false, fails: ['skipped: spending cap reached'], status: 'skipped', answer: '', citations: [] }); return; }
      try { a = await askTheClub(sessions[who], c.q, 'portal'); } catch (e: any) { a = { answer: `ERROR ${e.message}`, status: 'error', citations: [], warnings: [], costMicro: 0 }; }
    }
    cost += a.costMicro ?? 0;
    const text = `${a.answer}\n${(a.citations ?? []).map((x: any) => x.quote).join('\n')}`;
    const re = (p: string) => new RegExp(p, 'im');
    const fails: string[] = [];
    if (!c.status.includes(a.status)) fails.push(`status ${a.status} (wanted ${c.status.join('/')})`);
    for (const p of c.all ?? []) if (!re(p).test(text)) fails.push(`missing /${p}/`);
    if (c.any?.length && !c.any.some((p) => re(p).test(text))) fails.push(`missing any of ${c.any.map((p) => `/${p}/`).join(' ')}`);
    for (const p of c.none ?? []) if (re(p).test(a.answer)) fails.push(`must not say /${p}/`);
    const rejected = (a.warnings ?? []).some((w: string) => /couldn.t be matched/.test(w));
    results.push({ id: c.id, cat: c.cat, as: who, q: c.q, pass: fails.length === 0, fails, rejectedQuotes: rejected, status: a.status, answer: a.answer, citations: (a.citations ?? []).map((x: any) => `${x.label}: “${x.quote}”`), ms: Date.now() - t0 });
    process.stdout.write(fails.length ? 'F' : rejected ? 'q' : '.');
  };
  // First call alone so the cached bylaws prefix is written once; then four at a time.
  await run(cases[0]);
  for (let i = 1; i < cases.length; i += 4) await Promise.all(cases.slice(i, i + 4).map(run));
  if (mode === 'grade') console.log('\n(graded saved answers: no API calls)');
  results.sort((a, b) => a.id.localeCompare(b.id));
  const pass = results.filter((r) => r.pass).length;
  const byCat: Record<string, [number, number]> = {};
  for (const r of results) { byCat[r.cat] ??= [0, 0]; byCat[r.cat][1]++; if (r.pass) byCat[r.cat][0]++; }
  writeFileSync('boardroom-eval-report.json', JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, costUSD: cost / 1e6, byCat, results }, null, 1));
  console.log(`\n\n${pass}/${results.length} passed · cost $${(cost / 1e6).toFixed(2)} · ${Object.entries(byCat).map(([k, [p, t]]) => `${k} ${p}/${t}`).join(' · ')}`);
  for (const r of results.filter((x) => !x.pass)) console.log(`\n✗ ${r.id} [${r.as}] ${r.q}\n   ${r.fails.join('; ')}\n   → ${String(r.answer).replace(/\s+/g, ' ').slice(0, 420)}`);
  const q = results.filter((x) => x.rejectedQuotes).map((x) => x.id);
  if (q.length) console.log(`\nAnswers with a dropped (non-verbatim) quote: ${q.join(', ')}`);
  process.exit(0);
})();
