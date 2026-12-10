// Seed (or reset) the Sleepy Hollow demo board. Run: npx tsx --conditions=react-server scripts/boardroom-seed.ts
import { readFileSync } from 'fs';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) { const i = l.indexOf('='); if (i < 1) continue; process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, ''); }
const BYLAWS = 'C:/Users/darri/OneDrive/Documents/Sleepy Hollow Bylaws/Bylaws_Approved_2020-11-17.txt';
(async () => {
  const { seedSleepyHollowDemo } = await import('../src/lib/boardroom/demo/seed');
  const { buildBrief } = await import('../src/lib/boardroom/brief');
  const { getSupabaseAdmin } = await import('../src/lib/supabase/admin');
  const r = await seedSleepyHollowDemo(readFileSync(BYLAWS, 'utf8'));
  const briefId = await buildBrief(r.orgId, r.periodId);
  const db = getSupabaseAdmin();
  const { data: tres } = await db.from('br_people').select('id').eq('org_id', r.orgId).eq('name', 'Morgan Ellis').single();
  await db.from('br_briefs').update({ status: 'approved', approved_by: tres!.id, approved_at: new Date().toISOString(), gm_note: 'Payroll is over budget mainly from added lifeguard hours during the August heat wave and the new junior clinic coach; both were approved programs. Repairs ran high from the pool pump failure in July.' }).eq('id', briefId);
  const { data: b } = await db.from('br_briefs').select('insights').eq('id', briefId).single();
  console.log('seeded', r, '\ninsights:', JSON.stringify(b!.insights, null, 1));
})();
