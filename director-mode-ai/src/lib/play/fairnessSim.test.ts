/**
 * Fairness simulation: messy real nights through the REAL round engine.
 *
 * Every round here comes from guestMixer.generateRound (the function /p events call on Start and
 * Next round, which drives MixerMode's RoundGenerator and King of the Court's riverRound). Nothing
 * is re-implemented: the sim only plays host. It mirrors the three roster patches server.ts makes
 * between rounds (late arrival = appended to players, leaver = out:true, court lost = courts-1),
 * enters scores, and measures what came back.
 *
 * Deterministic: night specs come from a seeded PRNG, generateRound gets a seed, and Math.random
 * (which the generator uses for jitter and tie-breaks) is replaced by a seeded stream per night.
 *
 *   npx vitest run src/lib/play/fairnessSim.test.ts                      -> 240 nights (default)
 *   FAIRNESS_NIGHTS=1200 npx vitest run src/lib/play/fairnessSim.test.ts -> the full run
 *   FAIRNESS_REPORT=1 ...                                                -> print the numbers
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cannotGenerate, generateRound, newMixer,
  type GuestFormat, type GuestMixer, type GuestPlayer, type GuestRound,
} from '@/lib/mixer/guestMixer';

const NIGHTS = Math.max(6, Number(process.env.FAIRNESS_NIGHTS) || 240);
const REPORT = !!process.env.FAIRNESS_REPORT || !!process.env.FAIRNESS_NIGHTS;
const FORMATS: GuestFormat[] = ['doubles', 'maximize-courts', 'mixed-doubles', 'singles', 'king-of-court', 'team-battle'];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T,>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

interface SimPlayer extends GuestPlayer { skill: number; joinRound: number; leaveBefore: number | null }
interface Spec {
  night: number; format: GuestFormat; pairing: 'smart' | 'random'; courts: number; rounds: number;
  players: SimPlayer[]; noShows: number; courtLostBefore: number | null; teamSplit: { singles: number; doubles: number } | null;
}

const LEVELS = [2.5, 3.0, 3.5, 4.0, 4.5, 5.0];

/** One night's plan. The first N specs of a long run are the same as a short run's. */
function specFor(night: number): Spec {
  const r = mulberry32(0x5eed + night * 7919);
  const format = FORMATS[night % FORMATS.length];
  const pairing: 'smart' | 'random' = r() < 0.7 ? 'smart' : 'random'; // /p starts 'smart'; /try and the host's toggle are 'random'
  const signedUp = int(r, 5, 32);
  const courts = int(r, 1, 8);
  const rounds = int(r, 4, 8);
  const levelMode = pick(r, ['all', 'all', 'most', 'few', 'none']);
  const pMale = pick(r, [0.5, 0.5, 0.4, 0.6, 0.35]);
  const mk = (i: number, joinRound: number): SimPlayer => {
    const lv = pick(r, LEVELS);
    const has = levelMode === 'all' || (levelMode === 'most' && r() < 0.75) || (levelMode === 'few' && r() < 0.25);
    const p: SimPlayer = { id: `p${i}`, name: `P${String(i).padStart(2, '0')}`, skill: lv + (r() - 0.5) * 0.6, joinRound, leaveBefore: null };
    if (has) p.level = lv;
    if (format === 'mixed-doubles') p.gender = r() < pMale ? 'male' : 'female';
    return p;
  };
  let all = Array.from({ length: signedUp }, (_, i) => mk(i + 1, 1));
  // 0-3 no-shows: some never check in (not on the Start roster), some walk off mid-event.
  const noShows = int(r, 0, 3);
  for (let k = 0; k < noShows; k++) {
    const live = all.filter((p) => p.leaveBefore == null);
    if (live.length <= 5) break;
    const v = pick(r, live);
    if (r() < 0.5) all = all.filter((p) => p !== v); else v.leaveBefore = int(r, 2, rounds);
  }
  // 0-3 late arrivals, each joining before some later round.
  const late = int(r, 0, 3);
  for (let k = 0; k < late; k++) all.push(mk(signedUp + 1 + k, int(r, 2, rounds)));
  if (format === 'team-battle') { // most pick a side, the rest go to the smaller team (server.ts join/start)
    const count = (t: 'A' | 'B', upTo: SimPlayer[]) => upTo.filter((p) => p.team === t).length;
    for (const p of all) {
      const before = all.filter((q) => q.team && q.joinRound <= p.joinRound);
      p.team = r() < 0.5 ? pick(r, ['A', 'B'] as const) : count('A', before) <= count('B', before) ? 'A' : 'B';
    }
  }
  const courtLostBefore = courts >= 2 && r() < 0.4 ? int(r, 2, rounds) : null;
  const teamSplit = format === 'team-battle' && r() < 0.25 ? { singles: int(r, 0, 3), doubles: int(r, 1, 3) } : null;
  return { night, format, pairing, courts, rounds, players: all, noShows, courtLostBefore, teamSplit };
}

interface NightStats {
  format: GuestFormat; pairing: string; roundsMade: number; blocked: string | null;
  crashes: string[]; unassigned: number; duplicated: number; ghosts: number; badShape: number;
  emptyCourtRounds: number; sitSpread: number; sitSpreadSteady: number | null; maxSitStreak: number; consecSits: number; consecAvoidable: number;
  lateRounds: number; lateSits: number; lateFirstRoundSits: number; lateArrivals: number; othersRounds: number; othersSits: number;
  teams: number; partnerRepeats: number; oppPairs: number; oppRepeats: number;
  doublesDiffs: number[]; doublesExcess: number[]; singlesDiffs: number[]; maxMs: number;
}

const toPlayer = ({ skill: _s, joinRound: _j, leaveBefore: _l, ...p }: SimPlayer): GuestPlayer => p;
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The group a player competes with for a seat: their team in Team Battle, their gender in mixed. */
const groupOf = (f: GuestFormat, p: GuestPlayer) => (f === 'team-battle' ? p.team ?? '?' : f === 'mixed-doubles' ? p.gender ?? '?' : 'all');

function playNight(spec: Spec): NightStats {
  const r = mulberry32(0xc0ffee + spec.night * 104729);
  const s: NightStats = {
    format: spec.format, pairing: spec.pairing, roundsMade: 0, blocked: null, crashes: [], unassigned: 0, duplicated: 0, ghosts: 0, badShape: 0,
    emptyCourtRounds: 0, sitSpread: 0, sitSpreadSteady: null, maxSitStreak: 0, consecSits: 0, consecAvoidable: 0,
    lateRounds: 0, lateSits: 0, lateFirstRoundSits: 0, lateArrivals: 0, othersRounds: 0, othersSits: 0,
    teams: 0, partnerRepeats: 0, oppPairs: 0, oppRepeats: 0, doublesDiffs: [], doublesExcess: [], singlesDiffs: [], maxMs: 0,
  };
  const sim = new Map(spec.players.map((p) => [p.id, p]));
  let m: GuestMixer = {
    ...newMixer(), name: `night ${spec.night}`, courts: spec.courts, format: spec.format, pairing: spec.pairing, teamSplit: spec.teamSplit,
    players: spec.players.filter((p) => p.joinRound === 1).map(toPlayer), rounds: [], createdAt: '2026-01-01T00:00:00.000Z',
  };
  const partners = new Set<string>(), opponents = new Set<string>();
  const sits = new Map<string, number>(), streak = new Map<string, number>(), present = new Map<string, number>();
  let prevSat = new Set<string>();
  let steady = true; // no roster or court change all night

  for (let n = 1; n <= spec.rounds; n++) {
    if (n > 1) { // what the host's phone does between rounds (server.ts: addToMixer / outOfMixer / courts)
      const joiners = spec.players.filter((p) => p.joinRound === n);
      const leavers = new Set(spec.players.filter((p) => p.leaveBefore === n && p.joinRound < n).map((p) => p.id));
      if (joiners.length || leavers.size) steady = false;
      m = { ...m, players: [...m.players.map((p) => (leavers.has(p.id) ? { ...p, out: true } : p)), ...joiners.map(toPlayer)] };
      if (spec.courtLostBefore === n) { m = { ...m, courts: m.courts - 1 }; steady = false; }
    }
    const why = cannotGenerate(m);
    if (why) { s.blocked = why; break; }
    let round: GuestRound;
    const t0 = performance.now();
    try { round = generateRound(m, { seed: spec.night * 1000 + n }); }
    catch (e) { s.crashes.push(`${spec.format} night ${spec.night} round ${n}: ${e instanceof Error ? e.message : String(e)}`); break; }
    s.maxMs = Math.max(s.maxMs, performance.now() - t0);
    s.roundsMade++;

    /* ---- measure the round ---- */
    const active = m.players.filter((p) => !p.out);
    const activeIds = new Set(active.map((p) => p.id));
    const seen = new Map<string, number>();
    for (const id of [...round.matches.flatMap((x) => [...x.teamA, ...x.teamB]), ...round.sittingOut]) seen.set(id, (seen.get(id) ?? 0) + 1);
    for (const p of active) if (!seen.has(p.id)) s.unassigned++;
    for (const [id, c] of seen) { if (c > 1) s.duplicated++; if (!activeIds.has(id)) s.ghosts++; }
    const byId = new Map(active.map((p) => [p.id, p]));
    for (const x of round.matches) {
      const a = x.teamA.length, b = x.teamB.length;
      const ok = spec.format === 'singles' ? a === 1 && b === 1
        : spec.format === 'maximize-courts' || spec.format === 'team-battle' ? a === b && (a === 1 || a === 2)
        : a === 2 && b === 2;
      if (!ok) s.badShape++;
      if (spec.format === 'team-battle') {
        const ta = new Set(x.teamA.map((id) => byId.get(id)?.team)), tb = new Set(x.teamB.map((id) => byId.get(id)?.team));
        if (ta.size !== 1 || tb.size !== 1 || [...ta][0] === [...tb][0]) s.badShape++;
      }
    }
    if (new Set(round.matches.map((x) => x.court)).size !== round.matches.length || round.matches.length > m.courts) s.badShape++;

    // An empty court while the people sitting could have filled one (host-chosen Team Battle splits excepted).
    if (round.matches.length < m.courts && !spec.teamSplit) {
      const sat = round.sittingOut.map((id) => byId.get(id)!).filter(Boolean);
      const could = spec.format === 'singles' || spec.format === 'maximize-courts' ? sat.length >= 2
        : spec.format === 'team-battle' ? sat.some((p) => p.team === 'A') && sat.some((p) => p.team === 'B')
        : sat.length >= 4;
      if (could) s.emptyCourtRounds++;
    }

    // Sit-outs.
    const satNow = new Set(round.sittingOut);
    for (const p of active) {
      present.set(p.id, (present.get(p.id) ?? 0) + 1);
      const sp = sim.get(p.id)!;
      const isLate = sp.joinRound > 1;
      if (isLate) s.lateRounds++; else if (n > 1) s.othersRounds++;
      if (satNow.has(p.id)) {
        sits.set(p.id, (sits.get(p.id) ?? 0) + 1);
        streak.set(p.id, (streak.get(p.id) ?? 0) + 1);
        s.maxSitStreak = Math.max(s.maxSitStreak, streak.get(p.id)!);
        if (isLate) { s.lateSits++; if (sp.joinRound === n) s.lateFirstRoundSits++; } else if (n > 1) s.othersSits++;
        if (prevSat.has(p.id)) {
          s.consecSits++;
          // Avoidable: this round's sitters in their group could all have come from people who played last round.
          const g = groupOf(spec.format, p);
          const grp = active.filter((q) => groupOf(spec.format, q) === g);
          const sittingInGroup = grp.filter((q) => satNow.has(q.id)).length;
          const fresh = grp.filter((q) => !prevSat.has(q.id)).length;
          if (sittingInGroup <= fresh) s.consecAvoidable++;
        }
      } else streak.set(p.id, 0);
    }
    s.lateArrivals += active.filter((p) => sim.get(p.id)!.joinRound === n && n > 1).length;
    prevSat = satNow;

    // Repeats and level balance.
    for (const x of round.matches) {
      for (const t of [x.teamA, x.teamB]) if (t.length === 2) { s.teams++; if (partners.has(key(t[0], t[1]))) s.partnerRepeats++; }
      for (const a of x.teamA) for (const b of x.teamB) { s.oppPairs++; if (opponents.has(key(a, b))) s.oppRepeats++; }
      const lv = (id: string) => byId.get(id)?.level;
      const ids = [...x.teamA, ...x.teamB];
      if (ids.every((id) => lv(id) != null)) {
        if (ids.length === 4) {
          const [a1, a2, b1, b2] = ids.map((id) => lv(id)!);
          const d = Math.abs(a1 + a2 - b1 - b2);
          s.doublesDiffs.push(d);
          // Best the same four could do (Team Battle sides are fixed, so only partners could change there).
          if (spec.format !== 'team-battle') s.doublesExcess.push(d - Math.min(d, Math.abs(a1 + b1 - a2 - b2), Math.abs(a1 + b2 - a2 - b1)));
        } else if (ids.length === 2) s.singlesDiffs.push(Math.abs(lv(ids[0])! - lv(ids[1])!));
      }
    }
    for (const x of round.matches) {
      for (const t of [x.teamA, x.teamB]) if (t.length === 2) partners.add(key(t[0], t[1]));
      for (const a of x.teamA) for (const b of x.teamB) opponents.add(key(a, b));
    }

    /* ---- play it: the stronger side usually wins; a few ties go to a tiebreak; some courts never enter a score ---- */
    for (const x of round.matches) {
      if (spec.format !== 'king-of-court' && r() < 0.08) continue;
      const str = (t: string[]) => t.reduce((sum, id) => sum + sim.get(id)!.skill, 0) / t.length;
      const aWins = r() < 1 / (1 + Math.exp(-2.2 * (str(x.teamA) - str(x.teamB))));
      if (r() < 0.06) { x.scoreA = 4; x.scoreB = 4; x.tiebreak = aWins ? 'A' : 'B'; }
      else { const lose = int(r, 0, 5); x.scoreA = aWins ? 6 : lose; x.scoreB = aWins ? lose : 6; }
    }
    m = { ...m, rounds: [...m.rounds, round] };
  }

  // Sit-out spread among people who were there all night, within their seat group.
  const full = m.players.filter((p) => !p.out && sim.get(p.id)!.joinRound === 1 && present.get(p.id) === s.roundsMade);
  const groups = new Map<string, number[]>();
  for (const p of full) { const g = groupOf(spec.format, p); groups.set(g, [...(groups.get(g) ?? []), sits.get(p.id) ?? 0]); }
  for (const v of groups.values()) s.sitSpread = Math.max(s.sitSpread, Math.max(...v) - Math.min(...v));
  if (steady) s.sitSpreadSteady = s.sitSpread;
  return s;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (xs: number[], p: number) => { if (!xs.length) return 0; const o = [...xs].sort((a, b) => a - b); return o[Math.min(o.length - 1, Math.floor(p * o.length))]; };
const f2 = (x: number) => Math.round(x * 100) / 100;
const rate = (a: number, b: number) => (b ? `${f2((100 * a) / b)}%` : 'n/a');
const maxOf = (xs: number[]) => xs.reduce((a, b) => Math.max(a, b), 0);

function summarize(label: string, ns: NightStats[]) {
  const sum = (f: (n: NightStats) => number) => ns.reduce((a, n) => a + f(n), 0);
  const dd = ns.flatMap((n) => n.doublesDiffs), dx = ns.flatMap((n) => n.doublesExcess), sd = ns.flatMap((n) => n.singlesDiffs);
  const steady = ns.filter((n) => n.sitSpreadSteady != null).map((n) => n.sitSpreadSteady!);
  return {
    format: label, nights: ns.length, rounds: sum((n) => n.roundsMade),
    crashes: sum((n) => n.crashes.length), blocked: ns.filter((n) => n.blocked).length,
    unassigned: sum((n) => n.unassigned), dup: sum((n) => n.duplicated), ghosts: sum((n) => n.ghosts), badShape: sum((n) => n.badShape),
    emptyCourtRounds: sum((n) => n.emptyCourtRounds),
    sitSpreadMean: f2(mean(ns.map((n) => n.sitSpread))), sitSpreadMax: maxOf(ns.map((n) => n.sitSpread)),
    nightsSpread2plus: rate(ns.filter((n) => n.sitSpread >= 2).length, ns.length),
    steadyNights: steady.length, steadySpreadMax: maxOf(steady),
    consecSits: sum((n) => n.consecSits), consecAvoidable: sum((n) => n.consecAvoidable), maxSitStreak: maxOf(ns.map((n) => n.maxSitStreak)),
    lateSitRate: rate(sum((n) => n.lateSits), sum((n) => n.lateRounds)), othersSitRate: rate(sum((n) => n.othersSits), sum((n) => n.othersRounds)),
    lateSitOnArrival: rate(sum((n) => n.lateFirstRoundSits), sum((n) => n.lateArrivals)),
    partnerRepeat: rate(sum((n) => n.partnerRepeats), sum((n) => n.teams)), oppRepeat: rate(sum((n) => n.oppRepeats), sum((n) => n.oppPairs)),
    dblDiffMean: f2(mean(dd)), dblDiffP95: pct(dd, 0.95), dblDiffMax: maxOf(dd), dblExcessMean: f2(mean(dx)),
    sglDiffMean: f2(mean(sd)), sglDiffP95: pct(sd, 0.95), maxMs: Math.round(maxOf(ns.map((n) => n.maxMs))),
  };
}

function runAll(nights: number) {
  const all: NightStats[] = [];
  for (let i = 0; i < nights; i++) {
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(0xfa1e + i * 31337));
    try { all.push(playNight(specFor(i))); } finally { vi.restoreAllMocks(); }
  }
  return all;
}

describe(`fairness simulation (${NIGHTS} nights)`, () => {
  afterEach(() => vi.restoreAllMocks());

  it('covers the messy cases it claims to', () => {
    const specs = Array.from({ length: NIGHTS }, (_, i) => specFor(i));
    const n = specs.map((x) => x.players.filter((p) => p.joinRound === 1).length);
    expect(Math.min(...n)).toBeLessThanOrEqual(6);
    expect(Math.max(...n)).toBeGreaterThanOrEqual(30);
    expect(n.some((c) => c % 2 === 1)).toBe(true);
    expect(n.some((c) => c % 4 === 2)).toBe(true);
    expect(new Set(specs.map((x) => x.courts)).size).toBe(8);
    expect(new Set(specs.map((x) => x.rounds)).size).toBe(5);
    expect(new Set(specs.map((x) => x.format)).size).toBe(FORMATS.length);
    expect(specs.some((x) => x.players.some((p) => p.joinRound > 1))).toBe(true);
    expect(specs.some((x) => x.players.some((p) => p.leaveBefore != null))).toBe(true);
    expect(specs.some((x) => x.courtLostBefore != null)).toBe(true);
  });

  it('is deterministic: the same night twice gives the same rounds', () => {
    const twice = [0, 1].map(() => {
      vi.spyOn(Math, 'random').mockImplementation(mulberry32(42));
      const x = playNight(specFor(7));
      vi.restoreAllMocks();
      return JSON.stringify({ ...x, maxMs: 0 });
    });
    expect(twice[0]).toBe(twice[1]);
  });

  it('pairs fairly across every format', () => {
    const all = runAll(NIGHTS);
    const rows = [...FORMATS.map((f) => summarize(f, all.filter((n) => n.format === f))), summarize('ALL', all)];
    if (REPORT) {
      for (const row of rows) console.log(JSON.stringify(row));
      const blocked = new Map<string, number>();
      for (const n of all) if (n.blocked) blocked.set(`${n.format}: ${n.blocked}`, (blocked.get(`${n.format}: ${n.blocked}`) ?? 0) + 1);
      console.log('blocked nights', JSON.stringify([...blocked]));
      console.log('crashes', JSON.stringify(all.flatMap((n) => n.crashes).slice(0, 20)));
    }
    const total = rows[rows.length - 1];
    // Hard correctness: nothing thrown, nobody lost, doubled or left off, no malformed court.
    expect(all.flatMap((n) => n.crashes)).toEqual([]);
    expect(total.unassigned).toBe(0);
    expect(total.dup).toBe(0);
    expect(total.ghosts).toBe(0);
    expect(total.badShape).toBe(0);
    expect(total.emptyCourtRounds).toBe(0);

    // Fairness. Measured on the full 1,200-night run after the fixes; the bounds leave a little room.
    const num = (v: string) => (v === 'n/a' ? 0 : parseFloat(v));
    for (const row of rows.filter((x) => x.format !== 'ALL' && x.format !== 'king-of-court')) {
      const where = `${row.format}`;
      expect(row.steadySpreadMax, `${where}: sit-out spread on a night with no roster change`).toBeLessThanOrEqual(1);
      expect(row.sitSpreadMax, `${where}: sit-out spread on any night`).toBeLessThanOrEqual(2);
      // Sitting twice running when a fresh player in the same team/gender could have sat instead.
      expect(row.consecAvoidable, `${where}: avoidable back-to-back sit-outs`).toBeLessThanOrEqual(Math.ceil(row.rounds * 0.005));
      // A late arrival sits about as often as everyone else, not more to "catch up".
      expect(num(row.lateSitRate), `${where}: late arrivals' sit rate`).toBeLessThanOrEqual(num(row.othersSitRate) + 8);
    }
    for (const f of ['doubles', 'maximize-courts', 'mixed-doubles'] as const) {
      const row = rows.find((x) => x.format === f)!;
      expect(num(row.partnerRepeat), `${f}: repeat partners`).toBeLessThanOrEqual(6);
    }
    for (const f of ['doubles', 'maximize-courts'] as const) {
      // How much more lopsided a court's teams are than the best split of the same four players.
      expect(rows.find((x) => x.format === f)!.dblExcessMean, `${f}: level gap over the best split`).toBeLessThanOrEqual(0.45);
    }
    // King of the Court: winners stay, so sit-outs can't be level, but nobody is parked.
    const kotc = rows.find((x) => x.format === 'king-of-court')!;
    expect(kotc.sitSpreadMean).toBeLessThanOrEqual(2.8);
    expect(num(kotc.partnerRepeat)).toBeLessThanOrEqual(5);
    // Nothing freezes the host's phone (Team Battle on 7-8 courts took 8-20 s a round).
    expect(total.maxMs).toBeLessThan(3000);
  }, 1_800_000);
});
