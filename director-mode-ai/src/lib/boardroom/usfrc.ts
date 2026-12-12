/**
 * Club chart-of-accounts categories, aligned with the structure of the Uniform System of
 * Financial Reporting for Clubs (USFRC, HFTP/CMAA): operating departments, undistributed
 * expenses, capital income kept apart from operations, and the balance sheet. These are
 * descriptive keys, not the licensed USFRC account codes.
 *
 * guessCategory() is only a first suggestion; the treasurer approves every mapping.
 */

export type CatKind = 'op_rev' | 'cap_rev' | 'inv_rev' | 'op_exp' | 'non_op_exp' | 'capex' | 'bs_asset' | 'bs_liab' | 'bs_equity';

export const CATS: { key: string; label: string; kind: CatKind; dept?: string; words: RegExp }[] = [
  { key: 'dues', label: 'Membership dues', kind: 'op_rev', words: /\bdues\b(?!.*capital)/i },
  { key: 'guest_fees', label: 'Guest fees', kind: 'op_rev', words: /guest/i },
  { key: 'racquets_rev', label: 'Racquets revenue (lessons, clinics, leagues)', kind: 'op_rev', dept: 'racquets', words: /^(?!.*(swim|pool|aquatic|dive)).*(tennis|racquet|pickleball|lesson|clinic|league|stringing|court fee)/i },
  { key: 'aquatics_rev', label: 'Aquatics revenue (swim team, lessons)', kind: 'op_rev', dept: 'aquatics', words: /swim|pool|aquatic|dive/i },
  { key: 'fnb_rev', label: 'Food & beverage revenue', kind: 'op_rev', dept: 'fnb', words: /food|beverage|bar|snack|dining|f&b|cafe/i },
  { key: 'events_rev', label: 'Events & camps revenue', kind: 'op_rev', words: /event|camp|party|social|rental/i },
  { key: 'nonmember_rev', label: 'Nonmember revenue', kind: 'op_rev', words: /non-?member|public/i },
  { key: 'other_rev', label: 'Other operating revenue', kind: 'op_rev', words: /other income|misc.*income|late fee|fees? income/i },
  { key: 'initiation', label: 'Initiation fees (capital)', kind: 'cap_rev', words: /initiation|entrance|transfer fee/i },
  { key: 'capital_dues', label: 'Capital dues / reserve contributions', kind: 'cap_rev', words: /capital (dues|fee|contribution)|reserve contribution/i },
  { key: 'assessments', label: 'Assessments (capital)', kind: 'cap_rev', words: /assessment/i },
  { key: 'investment_income', label: 'Interest & investment income', kind: 'inv_rev', words: /interest income|investment|dividend/i },

  { key: 'payroll', label: 'Wages & salaries', kind: 'op_exp', words: /wage|salar|payroll(?!.*tax)|staff pay|lifeguard|coach pay/i },
  { key: 'payroll_burden', label: 'Payroll taxes & benefits', kind: 'op_exp', words: /payroll tax|benefit|workers.?comp|health ins|401|retirement/i },
  { key: 'racquets_exp', label: 'Racquets department expense', kind: 'op_exp', dept: 'racquets', words: /tennis|racquet|pickleball|ball|court (supplies|maint)/i },
  { key: 'aquatics_exp', label: 'Aquatics department expense', kind: 'op_exp', dept: 'aquatics', words: /swim|pool|chemical|aquatic/i },
  { key: 'fnb_exp', label: 'Food & beverage cost and expense', kind: 'op_exp', dept: 'fnb', words: /food|beverage|cost of (goods|sales)|cogs|snack/i },
  { key: 'maintenance', label: 'Repairs & maintenance', kind: 'op_exp', words: /repair|maint|landscap|janitor|cleaning|grounds/i },
  { key: 'utilities', label: 'Utilities', kind: 'op_exp', words: /utilit|electric|water|gas|pg&e|garbage|internet|phone/i },
  { key: 'admin', label: 'Administrative & general', kind: 'op_exp', words: /admin|office|accounting|legal|professional|software|bank|credit card|merchant|postage|dues & sub/i },
  { key: 'insurance', label: 'Insurance', kind: 'op_exp', words: /insurance/i },
  { key: 'property_tax', label: 'Property & other taxes', kind: 'op_exp', words: /property tax|tax(?!.*payroll)/i },
  { key: 'marketing', label: 'Marketing & member relations', kind: 'op_exp', words: /marketing|advertis|member relations|newsletter/i },
  { key: 'other_exp', label: 'Other operating expense', kind: 'op_exp', words: /other expense|misc/i },
  { key: 'interest_exp', label: 'Interest expense', kind: 'non_op_exp', words: /interest expense|loan interest|mortgage interest/i },
  { key: 'depreciation', label: 'Depreciation', kind: 'non_op_exp', words: /depreciation|amortization/i },
  { key: 'capex', label: 'Capital expenditures', kind: 'capex', words: /capital (expend|project|improvement)|capex|resurfac|replacement/i },

  { key: 'cash_operating', label: 'Operating cash', kind: 'bs_asset', words: /checking|operating (cash|account)|cash/i },
  { key: 'cash_reserve', label: 'Reserve / capital cash', kind: 'bs_asset', words: /reserve|savings|capital fund|money market/i },
  { key: 'land', label: 'Land', kind: 'bs_asset', words: /\bland\b/i },
  { key: 'fixed_assets', label: 'Buildings, courts & equipment (gross)', kind: 'bs_asset', words: /building|improvement|equipment|furniture|fixed asset|court|pool(?!.*chem)/i },
  { key: 'accum_depreciation', label: 'Accumulated depreciation', kind: 'bs_asset', words: /accumulated depreciation/i },
  { key: 'other_assets', label: 'Other assets', kind: 'bs_asset', words: /receivable|prepaid|deposit|inventory/i },
  { key: 'debt', label: 'Loans & mortgage', kind: 'bs_liab', words: /loan|mortgage|note payable|line of credit/i },
  { key: 'other_liab', label: 'Other liabilities', kind: 'bs_liab', words: /payable|accrued|deferred|unearned|liabilit/i },
  { key: 'net_assets', label: 'Net assets / members’ equity', kind: 'bs_equity', words: /net assets|equity|retained/i },
];

export const CAT = Object.fromEntries(CATS.map((c) => [c.key, c]));

export const DEPT_LABEL: Record<string, string> = { racquets: 'racquets', aquatics: 'aquatics', fnb: 'food & beverage' };

/** Words that tie an account to one department. A name with words from two departments ("Swim & Tennis Camp") ties to neither. */
const DEPT_WORDS: Record<string, RegExp> = {
  aquatics: /\b(swim\w*|pool|aquatic\w*|div(e|ing)|lifeguard\w*|water polo)\b/i,
  racquets: /\b(tennis|racquet\w*|pickleball|padel|platform tennis|squash|stringing)\b/i,
  fnb: /\b(food|beverage|snack\w*|bar|dining|f&b|cafe|grill|kitchen|restaurant|catering)\b/i,
};

/** The department an account's name points to, or null if it names none or more than one. */
export function deptHint(account: string): string | null {
  const hits = Object.keys(DEPT_WORDS).filter((d) => DEPT_WORDS[d].test(account));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * A department mapping that contradicts the account's own name: "Swim Team & Lessons" mapped to
 * racquets revenue. Moves money between departments, so the page warns and asks for confirmation.
 */
export function mappingConflict(account: string, category: string | null | undefined): string | null {
  const c = category ? CAT[category] : null;
  if (!c?.dept) return null;
  const hint = deptHint(account);
  if (!hint || hint === c.dept) return null;
  return `The name points to ${DEPT_LABEL[hint]}, but this line is mapped to ${c.label.replace(/ \(.*\)$/, '').toLowerCase()}. That moves its amount from ${DEPT_LABEL[hint]} to ${DEPT_LABEL[c.dept]} in the department results.`;
}

export function guessCategory(account: string, statement: 'pl' | 'bs'): string | null {
  const a = account.toLowerCase();
  const pool = CATS.filter((c) => (statement === 'bs' ? c.kind.startsWith('bs_') : !c.kind.startsWith('bs_')));
  // Order matters: specific words (accumulated depreciation, payroll tax, initiation) before broad ones.
  const priority = ['accum_depreciation', 'depreciation', 'interest_exp', 'payroll_burden', 'initiation', 'capital_dues', 'assessments', 'investment_income', 'capex', 'nonmember_rev', 'guest_fees', 'cash_reserve', 'land', 'debt'];
  for (const key of priority) {
    const c = pool.find((x) => x.key === key);
    if (c && c.words.test(a)) return c.key;
  }
  const isExpense = /expense|cost|wage|salar|supplies|repair|maint|utilit|insurance|tax|fee paid|chemical/i.test(a);
  const isRevenue = /revenue|income|sales|dues|fees?\b|tuition|registration/i.test(a) && !isExpense;
  for (const c of pool) {
    if (statement === 'pl') {
      if (isRevenue && !c.kind.endsWith('rev')) continue;
      if (isExpense && c.kind.endsWith('rev')) continue;
    }
    if (c.words.test(a)) return c.key;
  }
  return null;
}
