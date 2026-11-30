import { describe, it, expect } from 'vitest';
import { bindPack } from '../framework';
import { billMathPack, juniorBills, neverBilled, splitByMatches, tierPrice } from './billMath';

/**
 * What these guard:
 *   1. THE TOTAL MATCHES THE LINES — every family total is the sum of its kids, the grand total
 *      is the sum of the families, and the lines handed to the charging tool add up to it.
 *   2. The club's rules are applied the way the director taught them: price tiers by class
 *      count, the sibling discount on EVERY kid, one bill per family, never-billed people left off.
 *   3. A shared fee splits to the cent with nothing lost or invented.
 *   4. The pack only does sums: it has no tool that changes, sends or charges.
 */

// Sleepy Hollow's junior prices, as its house rules state them.
const RATES = [
  { level: 'Red', tiers: [{ from: 1, per_class: 35 }, { from: 4, per_class: 30 }, { from: 8, per_class: 25 }] },
  { level: 'Orange', tiers: [{ from: 1, per_class: 35 }, { from: 4, per_class: 30 }, { from: 8, per_class: 25 }] },
  { level: 'Green', tiers: [{ from: 1, per_class: 55 }, { from: 8, per_class: 40 }] },
  { level: 'Yellow', tiers: [{ from: 1, per_class: 70 }, { from: 4, per_class: 60 }, { from: 8, per_class: 50 }] },
];
const ctx = { userId: 'u1', db: {} as never, clubId: 'c1', clubName: 'Test Club', clubSlug: 'test', timeZone: 'America/Los_Angeles', role: 'owner' };
const pack = bindPack(billMathPack, ctx as never);
const dollars = (s: string) => Math.round(Number(s.replace(/[$,]/g, '')) * 100);

describe('price tiers', () => {
  it('uses the highest tier reached', () => {
    const red = RATES[0].tiers;
    expect(tierPrice(red, 1)).toBe(35);
    expect(tierPrice(red, 3)).toBe(35);
    expect(tierPrice(red, 4)).toBe(30);
    expect(tierPrice(red, 7)).toBe(30);
    expect(tierPrice(red, 8)).toBe(25);
    expect(tierPrice(red, 20)).toBe(25);
  });
  it('has no price below the first tier', () => {
    expect(tierPrice([{ from: 2, per_class: 30 }], 1)).toBeNull();
  });
});

describe('junior family bills', () => {
  it('5 Green classes is 5 x $55 = $275', () => {
    const r = juniorBills({ kids: [{ name: 'Ava Lee', level: 'Green', classes: 5 }], rates: RATES, sibling_discount_pct: 10 });
    expect(r.ok && r.grandTotal).toBe(27500);
    expect(r.ok && r.families[0].kids[0].discount).toBe(0); // one kid: no sibling discount
  });

  it('two siblings both get 10% off and roll up to one family bill ($108 + $108 = $216)', () => {
    const r = juniorBills({
      kids: [{ name: 'Emma Patel', level: 'Red', classes: 4 }, { name: 'Leo Patel', level: 'Red', classes: 4 }],
      rates: RATES, sibling_discount_pct: 10,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.families).toHaveLength(1);
    expect(r.families[0].kids.map((k) => k.total)).toEqual([10800, 10800]);
    expect(r.families[0].total).toBe(21600);
    expect(r.grandTotal).toBe(21600);
  });

  it('one kid in two classes is not a sibling pair', () => {
    const r = juniorBills({
      kids: [{ name: 'Sam Ortiz', level: 'Red', classes: 2 }, { name: 'Sam Ortiz', level: 'Orange', classes: 2 }],
      rates: RATES, sibling_discount_pct: 10,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.families[0].kids.every((k) => k.discount === 0)).toBe(true);
    expect(r.grandTotal).toBe(2 * 3500 + 2 * 3500);
  });

  it('leaves never-billed kids off, and they do not make a sibling discount', () => {
    const r = juniorBills({
      kids: [
        { name: 'Gavin Cohen', level: 'Yellow', classes: 6 },
        { name: 'Vivian Cohen', level: 'Yellow', classes: 4 },
        { name: 'Sam Lee', level: 'Yellow', classes: 9 },
      ],
      rates: RATES, sibling_discount_pct: 10, never_bill: ['Gavin Cohen', 'Vivian Cohen'],
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.skipped).toEqual(['Gavin Cohen', 'Vivian Cohen']);
    expect(r.families.map((f) => f.family)).toEqual(['Lee']);
    expect(r.grandTotal).toBe(9 * 5000);
  });

  it('a never-bill entry only matches the whole name', () => {
    expect(neverBilled('Gavin Cohen', ['Gavin Cohen'])).toBe(true);
    expect(neverBilled('gavin  COHEN', ['Gavin Cohen'])).toBe(true);
    expect(neverBilled('Gavin Cohn', ['Gavin Cohen'])).toBe(false);
    expect(neverBilled('Sarah Cohen', ['Gavin Cohen'])).toBe(false);
    expect(neverBilled('Sarah Cohen', ['Cohen'])).toBe(true); // a whole family can be listed by last name
    expect(neverBilled('Sarah Cohen', [''])).toBe(false);
  });

  it('keeps families apart by the family name when one is given', () => {
    const r = juniorBills({
      kids: [{ name: 'Mia Chen', family: 'Chen (Walnut)', level: 'Red', classes: 1 }, { name: 'Max Chen', family: 'Chen (Oak)', level: 'Red', classes: 1 }],
      rates: RATES, sibling_discount_pct: 10,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.families).toHaveLength(2);
    expect(r.grandTotal).toBe(7000); // no discount: they are not siblings
  });

  it('every total is the sum of what is under it, on a big mixed month', () => {
    const kids = Array.from({ length: 60 }, (_, i) => ({
      name: `Kid${i} Family${i % 23}`,
      level: RATES[i % RATES.length].level,
      classes: (i % 11) + 1,
    }));
    const r = juniorBills({ kids, rates: RATES, sibling_discount_pct: 10 });
    if (!r.ok) throw new Error(r.error);
    for (const f of r.families) {
      expect(f.total).toBe(f.kids.reduce((s, k) => s + k.total, 0));
      for (const k of f.kids) {
        expect(k.total).toBe(k.subtotal - k.discount);
        expect(Number.isInteger(k.total)).toBe(true);
      }
    }
    expect(r.grandTotal).toBe(r.families.reduce((s, f) => s + f.total, 0));
    expect(r.families.reduce((s, f) => s + f.kids.length, 0)).toBe(60);
  });

  it('refuses with a plain reason instead of guessing', () => {
    expect(juniorBills({ kids: [], rates: RATES })).toMatchObject({ ok: false });
    expect(juniorBills({ kids: [{ name: 'A B', level: 'Red', classes: 2 }], rates: [] })).toMatchObject({ ok: false });
    const unknown = juniorBills({ kids: [{ name: 'A B', level: 'Purple', classes: 2 }], rates: RATES });
    expect(unknown.ok).toBe(false);
    expect(!unknown.ok && unknown.error).toContain('Purple');
    expect(juniorBills({ kids: [{ name: 'A B', level: 'Red', classes: 0 }], rates: RATES })).toMatchObject({ ok: false });
    expect(juniorBills({ kids: [{ name: 'A B', level: 'Red', classes: 2.5 }], rates: RATES })).toMatchObject({ ok: false });
    expect(juniorBills({ kids: [{ name: 'A B', level: 'Red', classes: 2 }], rates: RATES, sibling_discount_pct: 140 })).toMatchObject({ ok: false });
  });
});

describe('the tool the staff calls', () => {
  it('hands the charging tool one line per family that adds up to the total it reports', async () => {
    const out: any = await pack.execute('junior_family_bills', {
      month: 'November',
      kids: [
        { name: 'Emma Patel', level: 'Red', classes: 4 },
        { name: 'Leo Patel', level: 'Red', classes: 4 },
        { name: 'Sam Lee', level: 'Yellow', classes: 9 },
        { name: 'Gavin Cohen', level: 'Yellow', classes: 6 },
      ],
      rates: RATES, sibling_discount_pct: 10, never_bill: ['Gavin Cohen', 'Vivian Cohen'],
    });
    expect(out.ok).toBe(true);
    expect(out.needsConfirm).toBeUndefined(); // sums only: there is nothing to confirm
    expect(out.grandTotal).toBe('$666');
    expect(out.families.map((f: any) => [f.family, f.total])).toEqual([['Lee', '$450'], ['Patel', '$216']]);
    expect(out.neverBilled).toEqual(['Gavin Cohen']);
    expect(out.chargeLines).toHaveLength(2);
    expect(out.chargeLines.reduce((s: number, l: any) => s + Math.round(l.amount * 100), 0)).toBe(dollars(out.grandTotal));
    expect(out.chargeLines.find((l: any) => l.person === 'Emma Patel').what).toBe('Junior classes November: Emma 4 Red, Leo 4 Red');
    expect(JSON.stringify(out.chargeLines)).not.toContain('Cohen');
  });

  it('passes a refusal through as a refusal', async () => {
    const out: any = await pack.execute('junior_family_bills', { kids: [{ name: 'A B', level: 'Teal', classes: 1 }], rates: RATES });
    expect(out.ok).toBe(false);
    expect(out.error).toContain('Teal');
  });

  it('has no tool that changes, sends or charges', () => {
    expect(billMathPack.tools.some((t) => t.destructive || t.immediate)).toBe(false);
    for (const s of pack.toolSchemas) expect((s.input_schema.properties as Record<string, unknown>).confirm).toBeUndefined();
  });
});

describe('splitting a shared fee by matches played', () => {
  it('$600 over 3, 2 and 1 matches is $300, $200, $100', () => {
    const r = splitByMatches(600, [{ name: 'Ann', matches: 3 }, { name: 'Bea', matches: 2 }, { name: 'Cat', matches: 1 }]);
    if (!r.ok) throw new Error(r.error);
    expect(r.shares.map((s) => s.share)).toEqual([30000, 20000, 10000]);
  });

  it('never loses or invents a cent, and someone with no matches pays nothing', () => {
    const r = splitByMatches(100, [{ name: 'Ann', matches: 1 }, { name: 'Bea', matches: 1 }, { name: 'Cat', matches: 1 }, { name: 'Dee', matches: 0 }]);
    if (!r.ok) throw new Error(r.error);
    expect(r.shares.reduce((s, p) => s + p.share, 0)).toBe(10000);
    expect(r.shares.find((p) => p.name === 'Dee')!.share).toBe(0);
    expect(Math.max(...r.shares.filter((p) => p.matches).map((p) => p.share)) - Math.min(...r.shares.filter((p) => p.matches).map((p) => p.share))).toBeLessThanOrEqual(1);
    for (const total of [599.99, 37.01, 1234.56]) {
      const x = splitByMatches(total, [{ name: 'A', matches: 5 }, { name: 'B', matches: 3 }, { name: 'C', matches: 3 }, { name: 'D', matches: 1 }]);
      if (!x.ok) throw new Error(x.error);
      expect(x.shares.reduce((s, p) => s + p.share, 0)).toBe(Math.round(total * 100));
    }
  });

  it('asks for the match counts instead of splitting evenly', async () => {
    expect(splitByMatches(600, [])).toMatchObject({ ok: false });
    expect(splitByMatches(600, [{ name: 'Ann', matches: 0 }])).toMatchObject({ ok: false });
    expect(splitByMatches(0, [{ name: 'Ann', matches: 1 }])).toMatchObject({ ok: false });
    const out: any = await pack.execute('split_shared_fee', { total: 600, people: [{ name: 'Ann', matches: 3 }, { name: 'Bea', matches: 2 }, { name: 'Cat', matches: 1 }] });
    expect(out.shares).toEqual(['Ann: 3 matches = $300', 'Bea: 2 matches = $200', 'Cat: 1 match = $100']);
    expect(out.chargeLines.reduce((s: number, l: any) => s + Math.round(l.amount * 100), 0)).toBe(dollars(out.total));
  });
});
