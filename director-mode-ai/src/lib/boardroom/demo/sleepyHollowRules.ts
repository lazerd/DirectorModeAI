import type { RuleRow } from '../preflight';

/**
 * Sleepy Hollow's governance rules, taken from its bylaws (approved 11/17/2020). Every quote
 * here is verbatim and is checked against the parsed bylaws in boardroom.test.ts, so a typo
 * fails the build instead of putting words in the bylaws' mouth.
 */
export const SH_RULES: RuleRow[] = [
  {
    key: 'board_quorum', label: 'Board quorum', route: 'board_meeting', status: 'verified',
    params: { quorum: { kind: 'fraction_in_office', num: 1, den: 2, min: 2 } },
    section_ref: 'Board of Directors › Meetings',
    quote: '50% of the total number of directors then in office shall constitute a quorum of the Board for the transaction of business; provided that the minimum number of directors necessary to constitute a quorum shall be two.',
  },
  {
    key: 'board_action', label: 'Ordinary board action', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_present' } },
    section_ref: 'Board of Directors › Meetings',
    quote: 'The act of a majority of the directors present at a meeting at which a quorum is present shall be the act of the Board',
  },
  {
    key: 'written_consent', label: 'Action without a meeting', route: 'written_consent', status: 'verified',
    params: { threshold: { kind: 'unanimous_in_office' } },
    section_ref: 'Board of Directors › Meetings',
    quote: 'Any action required or permitted to be taken by the Board may be taken without a meeting if all members of the Board shall individually or collectively consent to such action in writing.',
  },
  {
    key: 'dues_increase_cap', label: 'Dues increases above 5%', route: 'members', status: 'verified',
    params: { cap_pct: 5, member_threshold: 'majority of the active Proprietary Members' },
    section_ref: 'Membership › Fees, Dues and Assessments',
    quote: 'The Board shall not increase the annual dues by more than five percent (5%) in any calendar year, except by the approval of a majority of the active Proprietary Members.',
  },
  {
    key: 'assessment', label: 'Assessments', route: 'members', status: 'verified',
    params: { member_threshold: 'approval of a majority of the members' },
    section_ref: 'Board of Directors › Powers',
    quote: 'The Board of Directors shall not, without the approval of a majority of the members, have the power to increase dues more than five (5) percent during any calendar year, levy any assessment, borrow money other than for immediate operating expenses, or encumber or sell any corporate real property or any improvements thereon.',
  },
  {
    key: 'borrowing', label: 'Borrowing (other than immediate operating expenses)', route: 'members', status: 'verified',
    params: { member_threshold: 'approval of a majority of the members' },
    section_ref: 'Board of Directors › Powers',
    quote: 'borrow money other than for immediate operating expenses',
  },
  {
    key: 'real_property', label: 'Sell or encumber real property', route: 'members', status: 'verified',
    params: { member_threshold: 'approval of a majority of the members' },
    section_ref: 'Board of Directors › Powers',
    quote: 'encumber or sell any corporate real property or any improvements thereon',
  },
  {
    key: 'bylaw_amendment_board', label: 'Bylaw amendment by the board', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, conflicts_with: 'bylaw_amendment_alt' },
    section_ref: 'Miscellaneous › Section 9: Amendment of Bylaws',
    quote: 'These Bylaws may also be amended by a two-thirds vote of the entire Board of Directors at a meeting held pursuant to written notice in which the substance of the proposed amendment is set forth.',
  },
  {
    key: 'bylaw_amendment_alt', label: 'Bylaw amendment (Amendments section)', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_in_office' } },
    section_ref: 'Miscellaneous › Amendments',
    quote: 'The vote of a majority of the directors then in office, or the unanimous consent of the directors, without a meeting, shall be required to adopt an amendment to these Bylaws.',
  },
  {
    key: 'bylaw_amendment_members', label: 'Bylaw amendment by member ballot', route: 'members', status: 'verified',
    params: { member_threshold: 'majority of votes cast, at least 51% of active Proprietary members voting, within 90 days' },
    section_ref: 'Miscellaneous › Section 9: Amendment of Bylaws',
    quote: 'Proposed amendments must receive the approval of a majority of the votes cast, with not less than 51% of the active Proprietary Membership voting, and must be approved, if at all, within ninety (90) days of mailing of the required ballot.',
  },
  {
    key: 'admission', label: 'Admitting new members', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'fraction_in_office', num: 2, den: 3 } },
    section_ref: 'Membership › Classes and Qualifications of Members',
    quote: 'The names of those proposed members who receive the affirmative vote of at least two-thirds of the Directors in person or 100% of the Directors via email shall be tentatively qualified for membership.',
  },
  {
    key: 'discipline', label: 'Suspension or termination', route: 'board_meeting', status: 'verified',
    params: { steps: ['10 days notice', 'written response 3 days before'] },
    section_ref: 'Membership › Termination and Suspension of Membership',
    quote: 'The Board shall give the member who is the subject of the proposed action 10 days’ prior notice of the proposed suspension, or termination and the reasons therefore.',
  },
  {
    key: 'committee', label: 'Creating committees', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_in_office' } },
    section_ref: 'Board of Directors › Committees',
    quote: 'Appointments to any Committee shall be by a majority vote of the directors then in office.',
  },
  {
    key: 'self_dealing', label: 'Self-dealing transactions', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_in_office_excluding_interested' } },
    section_ref: 'Exempt Activities › Approval',
    quote: 'by a vote of a majority of the directors then in office, without counting the vote of the interested director or directors.',
  },
  {
    key: 'contracts', label: 'Contracts', route: 'board_meeting', status: 'verified',
    params: {},
    section_ref: 'Miscellaneous › Contracts, Notes, and Checks',
    quote: 'All contracts entered into on behalf of the Corporation must be authorized by the Board or the person or persons on whom such power may be conferred by the Board from time to time',
  },
  {
    key: 'budget', label: 'Annual budget', route: 'board_meeting', status: 'verified',
    params: {},
    section_ref: 'Board of Directors › Powers',
    quote: 'Transact all corporation business, and establish and implement an annual budget for corporation expenditures.',
  },
  {
    key: 'rules_change', label: 'Rules & regulations', route: 'board_meeting', status: 'verified',
    params: {},
    section_ref: 'Board of Directors › Powers',
    quote: 'Copies of such Rules and Regulations shall be distributed to each member and shall be effective one week after making available to members Online.',
  },
];
