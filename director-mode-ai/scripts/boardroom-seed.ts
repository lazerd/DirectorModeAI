// Seed (or reset) the fictional Oak Valley demo board. Run: npx tsx --conditions=react-server scripts/boardroom-seed.ts
// The sample bylaws live in the repo (src/lib/boardroom/demo/oakValleyBylaws.ts); nothing is read from outside it.
import { readFileSync } from 'fs';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) { const i = l.indexOf('='); if (i < 1) continue; process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, ''); }
(async () => {
  const { seedDemoBoard } = await import('../src/lib/boardroom/demo/seed');
  const { buildBrief } = await import('../src/lib/boardroom/brief');
  const { getSupabaseAdmin } = await import('../src/lib/supabase/admin');
  const r = await seedDemoBoard();
  const briefId = await buildBrief(r.orgId, r.periodId);
  const db = getSupabaseAdmin();
  const { data: tres } = await db.from('br_people').select('id').eq('org_id', r.orgId).eq('name', 'Morgan Ellis').single();
  // Morgan Ellis approves the Treasurer's Brief (which approves its period, as the app does), and the audit
  // trail records it under the app's own action name, before the reseed entry.
  const approvedAt = new Date(r.now - 2 * 3600_000).toISOString();
  const { data: per } = await db.from('br_fin_periods').select('label').eq('id', r.periodId).single();
  await db.from('br_fin_periods').update({ status: 'approved' }).eq('id', r.periodId);
  await db.from('br_audit').insert({ org_id: r.orgId, person_id: tres!.id, action: 'brief_approved', target: briefId, detail: { period: per?.label ?? null, sample: true }, created_at: approvedAt });
  await db.from('br_briefs').update({ created_at: new Date(r.now - 72 * 3600_000).toISOString(), status: 'approved', approved_by: tres!.id, approved_at: approvedAt, gm_note: 'Payroll is over budget mainly from added lifeguard hours during the August heat wave and the new junior clinic coach; both were approved programs. Repairs ran high from the pool pump failure in July.' }).eq('id', briefId);
  const { data: b } = await db.from('br_briefs').select('insights').eq('id', briefId).single();
  console.log('seeded', r, '\ninsights:', JSON.stringify(b!.insights, null, 1));
})();
