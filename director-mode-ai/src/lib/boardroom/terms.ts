/**
 * Does the roster match the club's own term rules? Rule-driven: the bylaws' term provisions are
 * stored as rules (director_terms, officer_terms) with params, and the People page lists every place
 * the roster contradicts them. Pure, so it's tested without a database.
 *
 *  director_terms: { term_years, staggered, elected_per_year }
 *  officer_terms:  { term_years, must_be_director }
 *
 * A director seat is a voting role. An officer appointment (president, vice president, secretary,
 * treasurer) is its own role with its own term, so a president can stop being president and keep
 * serving as a director. Clubs that recorded an officer as a single voting role still work: that role
 * counts as the seat, and its term is checked against the officer term too.
 */

export const OFFICER_ROLES = ['president', 'vice_president', 'secretary', 'treasurer'] as const;
const SEAT_ROLES = new Set(['director', ...OFFICER_ROLES]);
const OFFICE_LABEL: Record<string, string> = { president: 'President', vice_president: 'Vice President', secretary: 'Secretary', treasurer: 'Treasurer' };
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n: number) => NUM[n] ?? String(n);
const ref = (r?: string | null) => (r ? ` (${r.split('›').pop()!.trim()})` : '');
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const years = (a: string, b: string) => (new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / (365.25 * 86400000);
const SLACK = 0.05; // about 18 days: meeting dates move a little from year to year

export type TermRules = {
  director?: { term_years?: number; staggered?: boolean; elected_per_year?: number; ref?: string | null } | null;
  officer?: { term_years?: number; must_be_director?: boolean; ref?: string | null } | null;
};
export type RosterRole = { person_id: string; name: string; role: string; voting: boolean; term_start: string; term_end: string | null };

/** The club's term rules from its rules table, or null if none are on file. */
export function termRulesFrom(rules: { key: string; params: any; section_ref?: string | null }[]): TermRules | null {
  const d = rules.find((r) => r.key === 'director_terms');
  const o = rules.find((r) => r.key === 'officer_terms');
  if (!d && !o) return null;
  return {
    director: d ? { ...d.params, ref: d.section_ref ?? null } : null,
    officer: o ? { ...o.params, ref: o.section_ref ?? null } : null,
  };
}

export function rosterCheck(roles: RosterRole[], rules: TermRules | null): { problems: string[]; ok: string[] } {
  const problems: string[] = [];
  const ok: string[] = [];
  if (!rules) return { problems, ok };
  // One seat per person: their director role, or the voting office that stands in for it.
  const seatOf = new Map<string, RosterRole>();
  for (const r of roles.filter((x) => x.voting && SEAT_ROLES.has(x.role))) {
    const cur = seatOf.get(r.person_id);
    if (!cur || (r.role === 'director' && cur.role !== 'director')) seatOf.set(r.person_id, r);
  }
  const seats = Array.from(seatOf.values());
  const officers = roles.filter((r) => (OFFICER_ROLES as readonly string[]).includes(r.role));

  const D = rules.director;
  if (D) {
    const before = problems.length;
    if (D.term_years) {
      for (const s of seats) {
        if (!s.term_end) problems.push(`${s.name}’s director seat has no end date. Directors serve ${word(D.term_years)}-year terms${ref(D.ref)}.`);
        else if (years(s.term_start, s.term_end) > D.term_years + SLACK) problems.push(`${s.name}’s director term runs ${fmt(s.term_start)} to ${fmt(s.term_end)}, longer than the ${word(D.term_years)}-year term${ref(D.ref)}.`);
      }
    }
    const byYear = new Map<string, number>();
    for (const s of seats) if (s.term_end) byYear.set(s.term_end.slice(0, 4), (byYear.get(s.term_end.slice(0, 4)) ?? 0) + 1);
    if (D.staggered && seats.length >= 3 && byYear.size === 1) {
      const [y] = Array.from(byYear.keys());
      problems.push(`All ${seats.length} directors’ terms end in ${y}. The bylaws call for staggered terms${D.elected_per_year ? `, with ${word(D.elected_per_year)} elected each year` : ''}${ref(D.ref)}.`);
    } else if (D.elected_per_year) {
      for (const [y, n] of Array.from(byYear.entries()).sort()) {
        if (n > D.elected_per_year) problems.push(`${word(n).replace(/^./, (c) => c.toUpperCase())} directors’ terms end in ${y}; the bylaws elect ${word(D.elected_per_year)} each year${ref(D.ref)}.`);
      }
    }
    if (problems.length === before && seats.length) {
      const years = Array.from(byYear.entries()).sort().map(([y, n]) => `${n} in ${y}`).join(', ');
      ok.push(`Director terms match the bylaws${ref(D.ref)}: ${seats.length} seats${D.term_years ? `, ${word(D.term_years)}-year terms` : ''}${years ? `, ending ${years}` : ''}.`);
    }
  }

  const O = rules.officer;
  if (O) {
    const before = problems.length;
    for (const o of officers) {
      const office = OFFICE_LABEL[o.role] ?? o.role;
      if (O.term_years) {
        if (!o.term_end) problems.push(`${o.name}’s term as ${office} has no end date. Officers serve ${word(O.term_years)}-year terms${ref(O.ref)}.`);
        else if (years(o.term_start, o.term_end) > O.term_years + SLACK) problems.push(`${o.name}’s term as ${office} runs to ${fmt(o.term_end)}, longer than the ${word(O.term_years)}-year officer term${ref(O.ref)}.`);
      }
      const seat = seatOf.get(o.person_id);
      if (O.must_be_director && !seat) problems.push(`${o.name} is ${office} but holds no director seat. Officers must be directors${ref(O.ref)}.`);
      else if (seat && seat !== o && seat.term_end && o.term_end && o.term_end > seat.term_end) problems.push(`${o.name}’s term as ${office} runs past their director term (which ends ${fmt(seat.term_end)}).`);
    }
    if (problems.length === before && officers.length) ok.push(`Officer appointments match the bylaws${ref(O.ref)}: ${officers.length} officers${O.term_years ? `, ${word(O.term_years)}-year terms` : ''}${O.must_be_director ? ', each also a director' : ''}.`);
  }
  return { problems, ok };
}
