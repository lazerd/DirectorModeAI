// ClubMode Connector e2e (11/29/26): claim a pairing code for the QA Test Club (stands in for the
// director's "CONNECT 123456" text, no SMS), then queue jobs and wait for the connector's answers.
import { readFileSync } from 'fs';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) { const i = l.indexOf('='); if (i < 1) continue; process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, ''); }
const QA = 'b621be74-b738-40db-801f-619d9587ec0c', USER = '7ff5078a-ee6d-46b7-9af7-20b35f62729d';
(async () => {
  const { claimPairing } = await import('../src/lib/bridge/auth');
  const { runOnBridge } = await import('../src/lib/bridge/jobs');
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'pair') { console.log(await claimPairing(arg, QA, USER)); return; }
  const input = cmd === 'clubessential_import'
    ? { filename: 'TEST-delete-me.csv', summary: '1 test lesson, $1', csv: 'Member Number,Area,Item Name,Description,QTY,Price,Employee Name,Tax Exempt\n0000,Tennis,Member Tennis Lessons,TEST delete me,1,1.00,Test Pro,N\n' }
    : cmd === 'connector_site_check' ? { site: arg || 'topdog' } : {};
  const r = await runOnBridge({ kind: cmd as any, input, clubId: QA, userId: USER }, 60_000);
  console.log(JSON.stringify(r, null, 1));
})();
