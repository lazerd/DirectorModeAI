import type { DomainPack, ToolDef, ToolResult } from '../framework';
import { resolveClubCtx, type ClubCtx } from '../clubContext';

/*
 * Bill math pack (11/29/26): the sums a director asks the staff to work out before anything is
 * charged. "Bill the juniors: the Patel twins did 4 Red each, Sam did 9 Yellow", "split the $600
 * sectionals fee by matches played". The club's own rates and rules come from its house rules
 * (the staff passes them in); the arithmetic is done HERE, in code, so a 40-kid month adds up
 * the same way every time and the total always matches the lines.
 *
 * Nothing in this pack changes, sends or charges anything. It returns the lines; charging them
 * is the charging tool's job, behind its own preview and the director's yes.
 */

const cents = (dollars: number) => Math.round(dollars * 100);
const usd = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const norm = (t: unknown) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const lastName = (name: string) => name.trim().split(/\s+/).slice(-1)[0] ?? name.trim();

export interface RateTier { from: number; per_class: number }
export interface LevelRates { level: string; tiers: RateTier[] }
export interface KidIn { name: string; family?: string; level: string; classes: number }
export interface KidLine { name: string; level: string; classes: number; perClass: number; subtotal: number; discount: number; total: number }
export interface FamilyBill { family: string; kids: KidLine[]; total: number }

/** The per-class price for this many classes: the highest tier whose "from" has been reached. */
export function tierPrice(tiers: RateTier[], classes: number): number | null {
  const hit = [...tiers].sort((a, b) => a.from - b.from).filter((t) => classes >= t.from).pop();
  return hit ? hit.per_class : null;
}

/** Is this person on the club's never-bill list? Every word of a listed name must appear in theirs. */
export function neverBilled(name: string, list: string[]): boolean {
  const have = new Set(norm(name).split(' '));
  return list.some((n) => {
    const words = norm(n).split(' ').filter(Boolean);
    return words.length > 0 && words.every((w) => have.has(w));
  });
}

/**
 * Family bills for a month of junior classes. All money is whole cents.
 * - A kid's price per class comes from their level's tiers and how many classes they took.
 * - When two or more kids in one family are billed, EVERY kid gets the sibling discount.
 * - One bill per family. Anyone on the never-bill list is left off, and does not count as a sibling.
 */
export function juniorBills(input: { kids: KidIn[]; rates: LevelRates[]; sibling_discount_pct?: number; never_bill?: string[] }):
  | { ok: false; error: string }
  | { ok: true; families: FamilyBill[]; grandTotal: number; skipped: string[] } {
  const kids = Array.isArray(input?.kids) ? input.kids : [];
  const rates = Array.isArray(input?.rates) ? input.rates : [];
  if (!kids.length) return { ok: false, error: 'Which kids, which class, and how many classes each?' };
  if (kids.length > 300) return { ok: false, error: 'That is more than 300 lines; send them in two parts.' };
  if (!rates.length) return { ok: false, error: 'I need the price per class for each level (from the house rules) to work out the bills.' };
  const pct = Number(input?.sibling_discount_pct ?? 0);
  if (!(pct >= 0 && pct <= 100)) return { ok: false, error: 'The sibling discount must be between 0 and 100 percent.' };
  const never = (input?.never_bill ?? []).map(String).filter((n) => n.trim());

  const byLevel = new Map<string, RateTier[]>();
  for (const r of rates) {
    const tiers = (Array.isArray(r?.tiers) ? r.tiers : []).filter((t) => Number.isInteger(t?.from) && t.from >= 1 && Number(t?.per_class) >= 0);
    if (!norm(r?.level) || !tiers.length) return { ok: false, error: `The price list for "${r?.level ?? '?'}" is missing its prices.` };
    byLevel.set(norm(r.level), tiers);
  }

  const skipped: string[] = [];
  const fam = new Map<string, { label: string; kids: (KidIn & { perClass: number })[] }>();
  for (const k of kids) {
    const name = String(k?.name ?? '').trim();
    if (!name) return { ok: false, error: 'Every line needs the kid\'s name.' };
    if (!Number.isInteger(k?.classes) || k.classes < 1 || k.classes > 60) return { ok: false, error: `How many classes did ${name} take? (a whole number, 1 to 60)` };
    if (neverBilled(name, never)) { if (!skipped.includes(name)) skipped.push(name); continue; }
    const tiers = byLevel.get(norm(k.level));
    if (!tiers) return { ok: false, error: `No price for "${k.level}" (${name}). The levels I have prices for: ${rates.map((r) => r.level).join(', ')}.` };
    const perClass = tierPrice(tiers, k.classes);
    if (perClass == null) return { ok: false, error: `No price in the "${k.level}" list covers ${k.classes} class${k.classes === 1 ? '' : 'es'}.` };
    const label = String(k.family ?? '').trim() || lastName(name);
    const key = norm(label);
    if (!fam.has(key)) fam.set(key, { label, kids: [] });
    fam.get(key)!.kids.push({ ...k, name, perClass });
  }

  const families: FamilyBill[] = [...fam.values()].map((f) => {
    const siblings = new Set(f.kids.map((k) => norm(k.name))).size >= 2;
    const lines: KidLine[] = f.kids.map((k) => {
      const subtotal = cents(k.perClass) * k.classes;
      const discount = siblings ? Math.round((subtotal * pct) / 100) : 0;
      return { name: k.name, level: k.level, classes: k.classes, perClass: cents(k.perClass), subtotal, discount, total: subtotal - discount };
    });
    return { family: f.label, kids: lines, total: lines.reduce((s, l) => s + l.total, 0) };
  }).sort((a, b) => a.family.localeCompare(b.family));
  return { ok: true, families, grandTotal: families.reduce((s, f) => s + f.total, 0), skipped };
}

/**
 * Split one shared cost by how many matches each person played. Whole cents; the shares always
 * add up to the total exactly (leftover cents go to the people who played the most).
 */
export function splitByMatches(totalDollars: number, people: { name: string; matches: number }[]):
  | { ok: false; error: string }
  | { ok: true; total: number; matches: number; shares: { name: string; matches: number; share: number }[] } {
  const total = cents(Number(totalDollars));
  if (!(total > 0)) return { ok: false, error: 'How much is the fee?' };
  const list = (Array.isArray(people) ? people : []).map((p) => ({ name: String(p?.name ?? '').trim(), matches: Number(p?.matches) }));
  if (!list.length) return { ok: false, error: 'I need each player and how many matches they played (from the scorecards).' };
  if (list.some((p) => !p.name || !Number.isInteger(p.matches) || p.matches < 0)) return { ok: false, error: 'Each player needs a name and a whole number of matches played.' };
  const played = list.reduce((s, p) => s + p.matches, 0);
  if (!played) return { ok: false, error: 'Nobody has a match played, so there is nothing to split by.' };
  const shares = list.map((p) => ({ ...p, share: Math.floor((total * p.matches) / played) }));
  let left = total - shares.reduce((s, p) => s + p.share, 0);
  for (const p of [...shares].sort((a, b) => b.matches - a.matches)) {
    if (left <= 0) break;
    if (p.matches > 0) { p.share += 1; left -= 1; }
  }
  return { ok: true, total, matches: played, shares };
}

const tools: ToolDef<ClubCtx>[] = [
  {
    schema: {
      name: 'junior_family_bills',
      description:
        "Work out a month of junior class bills from class counts: each kid's price per class from the club's price tiers, the sibling discount for every kid when 2+ in a family play, and ONE bill per family. Use it whenever the director gives kids and class counts to bill (\"the Patel twins did 4 Red each\"), instead of doing the sums yourself. It charges nothing: it returns the family lines to preview with the charging tool.",
      input_schema: {
        type: 'object',
        properties: {
          kids: {
            type: 'array',
            description: 'One line per kid per class level.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: "The kid's full name." },
                family: { type: 'string', description: 'Family name when it differs from the kid\'s last name, or to keep two same-named families apart.' },
                level: { type: 'string', description: 'The class level, matching one in rates (e.g. "Red").' },
                classes: { type: 'integer', minimum: 1, description: 'Classes attended this month.' },
              },
              required: ['name', 'level', 'classes'],
            },
          },
          rates: {
            type: 'array',
            description: "The club's price per class for each level, from the house rules. A tier applies from that many classes up.",
            items: {
              type: 'object',
              properties: {
                level: { type: 'string' },
                tiers: { type: 'array', items: { type: 'object', properties: { from: { type: 'integer', minimum: 1, description: 'Applies from this many classes in the month.' }, per_class: { type: 'number', description: 'Dollars per class.' } }, required: ['from', 'per_class'] } },
              },
              required: ['level', 'tiers'],
            },
          },
          sibling_discount_pct: { type: 'number', description: 'Percent off EVERY kid when 2+ kids in one family are billed (from the house rules). 0 if none.' },
          never_bill: { type: 'array', items: { type: 'string' }, description: 'People the house rules say are never billed.' },
          month: { type: 'string', description: 'The month being billed, e.g. "November", for the line description.' },
        },
        required: ['kids', 'rates'],
      },
    },
    run: async (input): Promise<ToolResult> => {
      const r = juniorBills(input ?? {});
      if (!r.ok) return r;
      const month = String(input?.month ?? '').trim().slice(0, 20);
      return {
        ok: true,
        families: r.families.map((f) => ({
          family: f.family,
          total: usd(f.total),
          kids: f.kids.map((k) => `${k.name}: ${k.classes} ${k.level} x ${usd(k.perClass)} = ${usd(k.subtotal)}${k.discount ? `, less ${usd(k.discount)} sibling discount = ${usd(k.total)}` : ''}`),
        })),
        grandTotal: usd(r.grandTotal),
        neverBilled: r.skipped,
        // One line per family, ready for the charging tool's preview (person = one kid in the household).
        chargeLines: r.families.map((f) => ({
          person: f.kids[0].name,
          amount: f.total / 100,
          what: `Junior classes${month ? ' ' + month : ''}: ${f.kids.map((k) => `${k.name.split(/\s+/)[0]} ${k.classes} ${k.level}`).join(', ')}`.slice(0, 180),
        })),
        note: 'Nothing has been charged. To charge, preview chargeLines with the charging tool and wait for the director\'s yes.',
      };
    },
  },
  {
    schema: {
      name: 'split_shared_fee',
      description:
        'Split one shared team cost (a sectionals entry fee, a tournament fee) by matches played per person, to the cent, so the shares add up to the fee exactly. A default is not a match played. It charges nothing.',
      input_schema: {
        type: 'object',
        properties: {
          total: { type: 'number', description: 'The fee in dollars.' },
          people: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, matches: { type: 'integer', minimum: 0, description: 'Matches actually played (defaults not counted).' } }, required: ['name', 'matches'] } },
        },
        required: ['total', 'people'],
      },
    },
    run: async (input): Promise<ToolResult> => {
      const r = splitByMatches(Number(input?.total), input?.people ?? []);
      if (!r.ok) return r;
      return {
        ok: true,
        total: usd(r.total),
        matchesPlayed: r.matches,
        shares: r.shares.map((p) => `${p.name}: ${p.matches} match${p.matches === 1 ? '' : 'es'} = ${usd(p.share)}`),
        chargeLines: r.shares.filter((p) => p.share > 0).map((p) => ({ person: p.name, amount: p.share / 100 })),
        note: 'Nothing has been charged.',
      };
    },
  },
];

export const billMathPack: DomainPack<ClubCtx> = {
  domain: 'billmath',
  actionsPrompt: `BILL MATH. When the director gives you kids and class counts to bill, or a shared fee to split with each person's matches played, use junior_family_bills / split_shared_fee for the arithmetic: pass the club's prices, sibling discount and never-billed people from the house rules, and report the totals exactly as returned (one line per family, then the total). Never work a multi-person bill out in your head. These tools charge nothing. If the director wants it charged and you have a charging tool, preview the returned chargeLines with it and wait for a yes. If the house rules have no price for a level, ask for that one price.`,
  resolve: async (userId) => resolveClubCtx(userId),
  tools,
};
