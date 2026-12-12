import type { RuleRow } from '../preflight';
import type { MemberVote } from '../rules';

/**
 * The demo club's governance rules, taken from the fictional Oak Valley sample bylaws
 * (oakValleyBylaws.ts). Every quote is verbatim and is checked against the parsed bylaws in
 * boardroom.test.ts, so a typo fails the build instead of putting words in the bylaws' mouth.
 */
const A = {
  members: 'Article II – Membership',
  dues: 'Article III – Dues, Fees and Assessments',
  discipline: 'Article IV – Discipline of Members',
  meetings: 'Article V – Meetings of Members',
  board: 'Article VI – Board of Directors',
  committees: 'Article VII – Committees',
  finance: 'Article X – Finances and Records',
  club: 'Article IX – Club Rules',
  amend: 'Article XII – Amendments',
  general: 'Article XIII – General Provisions',
};
const MEMBERS = 'a majority of the votes cast by the Regular Members';
/**
 * The members' vote, structured so every screen states the same denominator: §5.5 (one vote per
 * Regular Membership in good standing), §2.2 (at most 360), §5.4 (quorum 25% of the voting power),
 * §5.7 (written ballot needs the same quorum in ballots returned), and "votes cast", not "all members".
 */
const MEMBER_VOTE: MemberVote = {
  voters: 'Regular Members in good standing, one vote per Regular Membership', voters_short: 'Regular Members',
  max_memberships: 360, quorum_pct: 25, threshold: { kind: 'majority_votes_cast' }, how: 'at a meeting of members or by written ballot',
};
const AMEND_MEMBER_VOTE: MemberVote = { ...MEMBER_VOTE, min_turnout_pct: 40 };

export const DEMO_RULES: RuleRow[] = [
  {
    key: 'board_quorum', label: 'Board quorum', route: 'board_meeting', status: 'verified',
    // A true majority (5 of 9, 5 of 8), not 50%.
    params: { quorum: { kind: 'fraction_in_office', num: 51, den: 100, min: 2 } },
    section_ref: `${A.board} › Section 6.10 Quorum`,
    quote: 'A majority of the directors then in office shall constitute a quorum for the transaction of business.',
  },
  {
    key: 'board_action', label: 'Ordinary board action', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_present' } },
    section_ref: `${A.board} › Section 6.11 Action of the Board`,
    quote: 'Every act or decision done or made by a majority of the directors present at a duly held meeting at which a quorum is present is the act of the Board',
  },
  {
    key: 'written_consent', label: 'Action without a meeting', route: 'written_consent', status: 'verified',
    params: { threshold: { kind: 'unanimous_in_office' } },
    section_ref: `${A.board} › Section 6.12 Action Without a Meeting`,
    quote: 'Any action required or permitted to be taken by the Board may be taken without a meeting if all directors then in office individually or collectively consent in writing to that action.',
  },
  {
    key: 'board_meeting_notice', label: 'Notice of special board meetings', route: 'board_meeting', status: 'verified',
    params: {},
    section_ref: `${A.board} › Section 6.9 Special Meetings`,
    quote: 'Notice of the time and place of a special meeting shall be given to each director at least four (4) days in advance if sent by first-class mail, or at least forty-eight (48) hours in advance if delivered personally, by telephone or by email.',
  },
  {
    key: 'dues_increase_cap', label: 'Dues increases above 5%', route: 'members', status: 'verified',
    params: { cap_pct: 5, member_threshold: MEMBERS, member_vote: MEMBER_VOTE },
    section_ref: `${A.dues} › Section 3.3 Limit on Dues Increases`,
    quote: 'The Board may increase the annual dues for Regular Memberships by not more than five percent (5%) in any fiscal year. Any larger increase requires the approval of a majority of the votes cast by the Regular Members, at a meeting of members or by written ballot.',
  },
  {
    // Rule-driven deadline: next year's dues are set no later than the regular December meeting.
    // Readiness (deadlineCheck) names that meeting's date and warns when a member vote can't finish first.
    key: 'dues_deadline', label: 'Deadline to set next year’s dues', route: 'board_meeting', status: 'verified',
    params: { deadline: { applies_to: ['dues_change'], meeting_kind: 'regular', month: 12, what: 'set dues for the following fiscal year' } },
    section_ref: `${A.dues} › Section 3.2 Annual Dues`,
    quote: 'The Board shall set dues for the following fiscal year no later than its regular meeting in December.',
  },
  {
    key: 'member_ballot', label: 'Members’ written ballot', route: 'members', status: 'verified',
    params: { ballot_min_days: 15 },
    section_ref: `${A.meetings} › Section 5.7 Action by Written Ballot`,
    quote: 'The ballot shall state the proposed action, give the member an opportunity to vote for or against it, and set a deadline for return of not less than fifteen (15) days.',
  },
  {
    key: 'member_meeting_notice', label: 'Notice of members’ meetings', route: 'members', status: 'verified',
    params: { notice_days: 10 },
    section_ref: `${A.meetings} › Section 5.3 Notice of Members' Meetings`,
    quote: 'Written notice of each meeting of members shall be given not less than ten (10) nor more than ninety (90) days before the meeting.',
  },
  {
    key: 'assessment', label: 'Assessments', route: 'members', status: 'verified',
    // §6.2(b) reserves the same power to the members ("levy any assessment"), so both are cited.
    params: { member_threshold: MEMBERS, member_vote: MEMBER_VOTE, also_section_refs: [`${A.board} › Section 6.2 Limits on the Board's Powers`] },
    section_ref: `${A.dues} › Section 3.4 Assessments`,
    quote: 'No assessment may be levied without the approval of a majority of the votes cast by the Regular Members, at a meeting of members or by written ballot.',
  },
  {
    key: 'borrowing', label: 'Borrowing beyond the operating line of credit', route: 'members', status: 'verified',
    // §6.2(c)'s own exception, structured: the board may draw on an operating line for ordinary operating
    // expenses up to $100,000 outstanding at any time (borrowing.ts tests every draw against it).
    params: { member_threshold: MEMBERS, member_vote: MEMBER_VOTE, exception: { kind: 'operating_line', cap_cents: 10_000_000, purpose: 'ordinary operating expenses' } },
    section_ref: `${A.board} › Section 6.2 Limits on the Board's Powers`,
    quote: '(c) borrow money, except under an operating line of credit for ordinary operating expenses not exceeding one hundred thousand dollars ($100,000) outstanding at any time; or',
  },
  {
    key: 'real_property', label: 'Sell or encumber real property', route: 'members', status: 'verified',
    params: { member_threshold: MEMBERS, member_vote: MEMBER_VOTE },
    section_ref: `${A.board} › Section 6.2 Limits on the Board's Powers`,
    quote: '(d) sell, mortgage, lease for a term of more than five (5) years, or otherwise encumber any real property of the Corporation or any substantial improvement on it.',
  },
  {
    // §2.2 caps, and §12.3(b): neither may be raised without the members.
    key: 'membership_caps', label: 'Number of memberships', route: 'members', status: 'verified',
    params: { caps: { regular: 360, associate: 40 }, member_threshold: 'a majority of the votes cast, with votes cast equal to at least 40% of the Regular Memberships', member_vote: AMEND_MEMBER_VOTE, also_section_refs: [`${A.amend} › Section 12.3 Amendments Requiring Member Approval`] },
    section_ref: `${A.members} › Section 2.2 Number of Memberships`,
    quote: 'The number of Regular Memberships shall not exceed three hundred sixty (360). The number of Associate Memberships shall not exceed forty (40) in any calendar year. Neither limit may be raised without the approval of the members under Section 12.3.',
  },
  {
    // §5.5: the voting unit (one vote per Regular Membership). Round 8: a counted ballot per adult changes it, a
    // change to members' voting rights only the members can approve (§12.3(d)); preflight asks first whether each ballot counts on its own.
    key: 'voting_unit', label: 'Members’ voting unit', route: 'members', status: 'verified',
    params: { voting_unit: 'membership', member_threshold: 'a majority of the votes cast, with votes cast equal to at least 40% of the Regular Memberships', member_vote: AMEND_MEMBER_VOTE, also_section_refs: [`${A.amend} › Section 12.3 Amendments Requiring Member Approval`] },
    section_ref: `${A.meetings} › Section 5.5 Voting Rights`,
    quote: 'Each Regular Membership in good standing is entitled to one vote on each matter submitted to a vote of the members.',
  },
  {
    // §12.3: bylaw topics only the members can change, whatever the motion calls itself ("policy", "interpretation").
    key: 'bylaw_member_topics', label: 'Amendments requiring member approval', route: 'members', status: 'verified',
    params: { member_topics: ['a', 'b', 'c', 'd', 'e'], member_threshold: 'a majority of the votes cast, with votes cast equal to at least 40% of the Regular Memberships', member_vote: AMEND_MEMBER_VOTE },
    section_ref: `${A.amend} › Section 12.3 Amendments Requiring Member Approval`,
    quote: 'The Board may not, without the approval of the members, adopt, amend or repeal any Bylaw that would:',
  },
  {
    key: 'bylaw_amendment_board', label: 'Bylaw amendment by the board', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, conflicts_with: 'bylaw_amendment_alt' },
    section_ref: `${A.general} › Section 13.2 Amendment of Bylaws`,
    quote: 'These Bylaws may be amended by a two-thirds (2/3) vote of the entire Board of Directors at any meeting, provided that written notice setting out the substance of the proposed amendment was given to every director at least seven (7) days before the meeting.',
  },
  {
    key: 'bylaw_amendment_alt', label: 'Bylaw amendment (Amendments article)', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_in_office' } },
    section_ref: `${A.amend} › Section 12.1 Amendment by the Board`,
    quote: 'Subject to Section 12.3, these Bylaws may be adopted, amended or repealed by the vote of a majority of the directors then in office.',
  },
  {
    key: 'bylaw_amendment_members', label: 'Bylaw amendment by the members', route: 'members', status: 'verified',
    params: { member_threshold: 'a majority of the votes cast, with votes cast equal to at least 40% of the Regular Memberships', member_vote: AMEND_MEMBER_VOTE },
    section_ref: `${A.amend} › Section 12.2 Amendment by the Members`,
    quote: 'An amendment is approved by a majority of the votes cast, provided that the number of votes cast is at least forty percent (40%) of the Regular Memberships.',
  },
  {
    key: 'admission', label: 'Admitting new members', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'fraction_present', num: 2, den: 3 } },
    section_ref: `${A.members} › Section 2.4 Admission`,
    quote: 'Applicants shall be admitted by the affirmative vote of two-thirds (2/3) of the directors present at a meeting at which a quorum is present.',
  },
  {
    key: 'discipline', label: 'Suspension or expulsion', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_in_office' }, steps: ['10 days notice', 'written response 3 days before'], notice_days: 10, response_days_before: 3 },
    section_ref: `${A.discipline} › Section 4.2 Notice and Response`,
    quote: "The Board shall give the member at least ten (10) days' prior written notice of the proposed suspension or expulsion and the reasons for it.",
  },
  {
    key: 'committee', label: 'Creating committees', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_in_office' } },
    section_ref: `${A.committees} › Section 7.1 Board Committees`,
    quote: 'The creation of any such committee, and appointments to it, require the vote of a majority of the directors then in office.',
  },
  {
    key: 'self_dealing', label: 'Self-dealing transactions', route: 'board_meeting', status: 'verified',
    params: { threshold: { kind: 'majority_in_office_excluding_interested' } },
    section_ref: `${A.board} › Section 6.15 Self-Dealing Transactions`,
    quote: 'by a vote of a majority of the directors then in office without counting the vote of the interested director or directors.',
  },
  {
    key: 'contracts', label: 'Contracts', route: 'board_meeting', status: 'verified',
    params: {},
    section_ref: `${A.finance} › Section 10.3 Contracts`,
    quote: 'Unless so authorized by the Board, no officer, agent or employee may bind the Corporation by any contract.',
  },
  {
    key: 'budget', label: 'Annual budget', route: 'board_meeting', status: 'verified',
    params: {},
    section_ref: `${A.finance} › Section 10.2 Budget`,
    quote: 'Before the start of each fiscal year, the Board shall adopt an annual operating budget and a capital budget for the Corporation.',
  },
  {
    key: 'rules_change', label: 'Club rules', route: 'board_meeting', status: 'verified',
    params: {},
    section_ref: `${A.club} › Section 9.1 Club Rules`,
    quote: "Rules take effect seven (7) days after they are posted at the clubhouse and on the Club's website, unless the Board finds that a safety matter requires a rule to take effect immediately.",
  },
];
