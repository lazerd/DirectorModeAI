import type { BoundPack, DomainPack } from './framework';
import { bindPack } from './framework';
import { jttPack } from './packs/jtt';
import { benchmarksPack } from './packs/benchmarks';
import { calendarPack } from './packs/calendar';
import { clubSitePack } from './packs/clubSite';
import { programsPack } from './packs/programs';
import { attendancePack } from './packs/attendance';
import { courtsTodayPack } from './packs/courtsToday';
import { captainPack } from './packs/captain';
import { leaguesPack } from './packs/leagues';
import { commsPack } from './packs/comms';
import { eventsPack } from './packs/events';
import { peoplePack } from './packs/people';
import { opsPack } from './packs/ops';
import { proshopPack } from './packs/proshop';
import { clinicsPack } from './packs/clinics';
import { clubspotPack } from './packs/clubspot';
import { houseRulesPack } from './packs/houseRules';
import { billMathPack } from './packs/billMath';

// The set of domain packs the assistant can draw on. To give a new page
// conversational actions, write a pack (src/lib/assistant/packs/<domain>.ts)
// and add it here — the chat route needs no changes.
const PROVIDERS: DomainPack<any>[] = [
  jttPack,
  benchmarksPack,
  calendarPack,
  clubSitePack,
  programsPack,
  attendancePack,
  courtsTodayPack,
  captainPack,
  leaguesPack,
  commsPack,
  eventsPack,
  peoplePack,
  opsPack,
  proshopPack,
  clinicsPack,
  clubspotPack,
  houseRulesPack,
  billMathPack,
];

/**
 * Resolve every pack that is available for this user on this page, each bound to
 * its own context. The route unions their tool schemas and appends each pack's
 * actionsPrompt. A pack whose resolve() returns null (not applicable / no
 * permission) is simply skipped; a pack that throws is skipped too.
 */
export async function resolvePacks(userId: string, page: string | undefined): Promise<BoundPack[]> {
  const bound: BoundPack[] = [];
  for (const p of PROVIDERS) {
    let ctx: unknown = null;
    try { ctx = await p.resolve(userId, page); } catch { ctx = null; }
    if (ctx == null) continue;
    bound.push(bindPack(p, ctx));
  }
  return bound;
}
