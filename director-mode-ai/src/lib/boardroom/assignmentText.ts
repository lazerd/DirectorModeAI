/**
 * Words on an assignment that depend on its title. A budget on "Get three bids for pool plaster
 * replacement" is the project's budget, not the cost of getting bids, so it is labeled with the project:
 * "Pool plaster project budget: $175,000 · Spent to date: $0".
 */
const LEAD = /^(?:get|obtain|collect|gather|request|solicit|seek)\s+(?:(?:two|three|four|five|\d+|competitive|written)\s+)*(?:bids?|quotes?|proposals?|estimates?)\s+(?:for|on)\s+(?:the\s+)?/i;
const TAIL = /\s+(?:replacement|project|work|repairs?|renovation)$/i;

/** "Pool plaster" from "Get three bids for pool plaster replacement"; null when the title isn't about a project. */
export function projectOf(title: string): string | null {
  const t = String(title ?? '').trim();
  if (!LEAD.test(t)) return null;
  const rest = t.replace(LEAD, '').replace(TAIL, '').trim();
  return rest ? rest[0].toUpperCase() + rest.slice(1) : null;
}

/** "Pool plaster project budget" or, when the project can't be named, "Project budget". */
export function budgetLabel(title: string): string {
  const p = projectOf(title);
  return p ? `${p} project budget` : 'Project budget';
}
