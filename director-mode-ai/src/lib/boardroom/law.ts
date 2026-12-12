/**
 * Plain-language background on the statute layer, by entity type. This is guidance for the
 * assistant's reasoning, never quoted as authority, and every answer that leans on it tells the
 * board to confirm with counsel. The citable, maintained statutory rules (with applicability and
 * triggers) live in statutes.ts and reach Ask as sources.
 */
export function lawNotes(org: { entity_form: string; state: string; tax_status: string }): string {
  const n: string[] = [];
  if (org.state === 'CA' && org.entity_form === 'ca_mutual_benefit') {
    n.push('California Nonprofit Mutual Benefit Corporation Law. Corp. Code §7211: unless the bylaws say otherwise, a board quorum is a majority of authorized directors and an act needs a majority of directors present at a meeting with a quorum; directors may not vote by proxy; action without a meeting needs the written consent of all directors (narrow exceptions for interested directors).');
    n.push('§7233 governs self-dealing by directors. §7341 governs expelling or suspending members (fair and reasonable procedure, notice and a chance to be heard). §7513 governs member written ballots. §§8320–8334 give members and directors inspection rights to records and minutes.');
  }
  if (org.entity_form === 'hoa_davis_stirling') {
    n.push('Davis-Stirling Act applies: §4910 bars board action outside a meeting except narrow emergencies; §4920 notice; §4935 executive session limits; §§5100–5125 elections and secret ballots; §5605 assessment increase limits.');
  }
  if (org.tax_status === '501c7') {
    n.push('501(c)(7) social club: substantially all activities must be for members\' pleasure and recreation. IRS guideline: up to 35% of gross receipts from outside sources including investment income, of which no more than 15% from nonmember use of facilities and services.');
  }
  return n.join(' ');
}
