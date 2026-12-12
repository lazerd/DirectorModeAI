/**
 * The statutory rules layer: a small, maintained set of state-law rules that sit above a club's
 * own bylaws. Pure (no database, no server-only), so Ask, the AI connector, motion preflight and
 * the unit tests all read the same rules.
 *
 * Each rule is a plain-language SUMMARY of a statute, never the official text, and every answer
 * that leans on one still recommends counsel. Rules apply only where their applicability matches
 * the club (state + entity form); a club we have no rules for gets none, and Ask says the
 * documents can't establish statutory authority.
 *
 * Maintenance: when a section is re-verified, update `verified` and the text together. Sources
 * were checked against the FindLaw pages listed in `checkedAt` (current through January 1, 2026)
 * on December 11, 2026; `url` points to the official California Legislative Information page.
 */

export type StatuteApplicability = { state: string; entityForms: string[] };

export type Statute = {
  key: string;
  /** How Ask cites it: "California Corporations Code §7150". */
  citation: string;
  title: string;
  /** Plain-language summary, numbered where the statute is. This is what the AI reads and may quote. */
  summary: string;
  applies: StatuteApplicability;
  topics: string[];
  /** The question (or motion text) must match ALL of one group's patterns. */
  triggers: RegExp[][];
  /** A narrower rule that, when it matches, already covers this one. */
  coveredBy?: string;
  url: string;
  checkedAt: string;
  verified: string;
};

const CA_NMBC: StatuteApplicability = { state: 'CA', entityForms: ['ca_mutual_benefit'] };
const leginfo = (n: string) => `https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CORP&sectionNum=${n}`;
const findlaw = (n: string) => `https://codes.findlaw.com/ca/corporations-code/corp-sect-${n}/`;
const VERIFIED = '2026-12-11';

const BYLAW = /\bby-?laws?\b/i;
const AMEND = /\b(amend\w*|chang\w*|adopt\w*|repeal\w*|revis\w*|rewrit\w*|add\w*|creat\w*|modif\w*)\b/i;
const NEW_CLASS = /\b(new|another|additional|second|separate|creat\w*|add\w*|establish\w*|authoriz\w*|introduc\w*)\b[^.?!]{0,60}\b(class|classes|category|categories|tier|tiers)\b[^.?!]{0,40}\bmember/i;
const NEW_CLASS_2 = /\bmember(ship)?s?\s+(class|classes|category|categories|tier|tiers)\b/i;
/** Taking away, limiting or changing how members vote (only with "member" nearby, so a change to the board's own vote doesn't match). */
const MEMBER_VOTE_CHANGE = /\b(remov|eliminat|reduc|limit|restrict|chang|end|suspend|strip|deny|denie|withdraw|take away|takes away)\w*\b[^.]{0,40}\b(vote|votes|voting)\b/i;
const NEW_WORD = /\b(new|another|additional|second|separate|creat\w*|add\w*|establish\w*|authoriz\w*|introduc\w*)\b/i;

export const STATUTES: Statute[] = [
  {
    key: 'ca_7150_new_class',
    citation: 'California Corporations Code §7150',
    title: 'A new membership class needs the members, not just the board',
    summary: [
      'California Corporations Code §7150 (Nonprofit Mutual Benefit Corporation Law), plain-language summary, not the official text.',
      '§7150(a): the board may adopt, amend or repeal bylaws unless the action would (1) materially and adversely affect members’ rights as to voting, dissolution, redemption or transfer; (2) increase or decrease the number of members authorized, in total or for any class; (3) exchange, reclassify or cancel all or part of the memberships; or (4) authorize a new class of membership.',
      'So a bylaw amendment that authorizes a new class of membership is outside the board’s power to amend the bylaws on its own, however many directors vote for it, unanimous included. The members must approve it.',
      '§7150(b)(6): approval of the members of a class is also required when the action would authorize a new class of memberships.',
      '§7150(c): the articles or bylaws may restrict or eliminate the board’s power to amend bylaws. Nothing in §7150 lets a club’s bylaws give the board more than this.',
      'Whether a group the club calls “members” are members under the Code (for example a nonvoting group with no statutory rights) is a legal question for counsel.',
    ].join('\n'),
    applies: CA_NMBC,
    topics: ['bylaw_amendment', 'membership_class'],
    triggers: [[NEW_CLASS], [NEW_CLASS_2, NEW_WORD], [/\bnon-?voting\b/i, /\bmember/i, NEW_WORD]],
    url: leginfo('7150'), checkedAt: findlaw('7150'), verified: VERIFIED,
  },
  {
    key: 'ca_7150',
    citation: 'California Corporations Code §7150',
    title: 'What the board can and can’t change in the bylaws on its own',
    summary: [
      'California Corporations Code §7150 (Nonprofit Mutual Benefit Corporation Law), plain-language summary, not the official text.',
      '§7150(a): the board may adopt, amend or repeal bylaws unless the action would (1) materially and adversely affect members’ rights as to voting, dissolution, redemption or transfer; (2) increase or decrease the number of members authorized, in total or for any class; (3) exchange, reclassify or cancel all or part of the memberships; or (4) authorize a new class of membership. Those changes need the members.',
      '§7150(b): the members may adopt, amend or repeal bylaws. Approval of the members of a class is also required when the action would, among other things, materially and adversely affect that class differently from another class, change the number of memberships authorized for that class, increase those authorized for another class, exchange, reclassify or cancel that class’s memberships, or authorize a new class of memberships.',
      '§7150(c): the articles or bylaws may restrict or eliminate the board’s power to amend bylaws.',
      '§7150(d): bylaws may require the written approval of a specified person for an amendment.',
    ].join('\n'),
    applies: CA_NMBC,
    topics: ['bylaw_amendment'],
    triggers: [[BYLAW, AMEND], [/\bamendment\b/i, /\b(board|director|member)/i]],
    coveredBy: 'ca_7150_new_class',
    url: leginfo('7150'), checkedAt: findlaw('7150'), verified: VERIFIED,
  },
  {
    key: 'ca_7211',
    citation: 'California Corporations Code §7211',
    title: 'Board meetings, quorum, votes and action without a meeting',
    summary: [
      'California Corporations Code §7211, plain-language summary, not the official text. Subdivision (a) applies unless the articles or bylaws provide otherwise, within the limits noted.',
      '§7211(a)(2): special board meetings need four days’ notice by first-class mail, or 48 hours’ notice delivered personally, by telephone or by electronic transmission. Notice need not state the purpose.',
      '§7211(a)(6): directors may take part by conference telephone or video if all can hear one another; other electronic means count only if every director can communicate with all others at the same time.',
      '§7211(a)(7): a quorum is a majority of the authorized number of directors. The articles or bylaws may set a lower quorum, but never less than one-fifth of the authorized number or two, whichever is larger (one if only one director is authorized).',
      '§7211(a)(8): an act of a majority of the directors present at a meeting at which a quorum is present is the act of the board (subject to other sections, such as self-dealing). The articles or bylaws may not allow a smaller vote. A meeting that started with a quorum may continue after directors leave if each action is approved by at least a majority of the required quorum.',
      '§7211(b): the board may act without a meeting only if all directors consent in writing; the consents are filed with the minutes and have the same effect as a unanimous vote. There is a narrow exception for interested directors who abstain in writing.',
      '§7211(c): each director has one vote, and directors may not vote by proxy.',
    ].join('\n'),
    applies: CA_NMBC,
    topics: ['board_action', 'quorum', 'written_consent', 'meetings'],
    triggers: [
      [/\bquorum\b/i], [/\bwritten consent\b|\bunanimous consent\b|\bwithout a meeting\b|\bby e-?mail\b/i], [/\bproxy|proxies\b/i],
      [/\bdirectors?\b/i, /\bpresent\b/i], [/\bspecial meeting\b/i], [/\b\d+\s*[–-]\s*\d+(\s*[–-]\s*\d+)?\b/, /\b(pass|carry|carried|fail|vote|votes)\b/i],
      [/\babstain\w*|\babstention/i, /\b(pass|carry|count|vote)/i], [/\bnotice\b/i, /\bboard meeting\b/i],
    ],
    url: leginfo('7211'), checkedAt: findlaw('7211'), verified: VERIFIED,
  },
  {
    key: 'ca_7212',
    citation: 'California Corporations Code §7212',
    title: 'What a board committee can and can’t do',
    summary: [
      'California Corporations Code §7212, plain-language summary, not the official text.',
      '§7212(a): the board may create committees of two or more directors by a resolution adopted by a majority of the directors then in office, provided a quorum is present. A committee has the board’s authority only as far as that resolution or the bylaws give it, and never the power to: (1) approve anything that also needs the members’ approval; (2) fill vacancies on the board or on a committee that has board authority; (3) fix directors’ compensation for serving on the board or a committee; (4) amend or repeal bylaws or adopt new ones; (5) amend or repeal a board resolution that by its terms can’t be amended or repealed; (6) appoint board committees or their members; (7) spend corporate funds to support a director nominee when more people are nominated than can be elected; or (8) approve certain self-dealing transactions involving assets held in charitable trust.',
      '§7212(b): a committee that exercises the board’s authority may include only directors. The board may create advisory committees without board authority, and those may include non-directors.',
    ].join('\n'),
    applies: CA_NMBC,
    topics: ['committee'],
    triggers: [[/\bcommittees?\b/i]],
    url: leginfo('7212'), checkedAt: findlaw('7212'), verified: VERIFIED,
  },
  {
    key: 'ca_7341',
    citation: 'California Corporations Code §7341',
    title: 'Expelling or suspending a member: fair and reasonable procedure',
    summary: [
      'California Corporations Code §7341, plain-language summary, not the official text.',
      '§7341(a)–(b): no member may be expelled or suspended, and no membership terminated or suspended, except in good faith and by a fair and reasonable procedure; an action that doesn’t follow this section is void.',
      '§7341(c): a procedure is fair and reasonable if it is in the articles or bylaws (or sent to all members annually), gives the member at least 15 days’ prior notice of the action and the reasons, and gives the member an opportunity to be heard, orally or in writing, not less than five days before the effective date, by a person or body authorized to decide that the action not take place. A court may find another procedure fair and reasonable in the circumstances.',
      '§7341(d): notice may be given by any method reasonably calculated to give actual notice; mailed notice goes first-class or registered to the member’s last address on the club’s records.',
      '§7341(e): a challenge must be brought within one year after the date of the expulsion, suspension or termination.',
      '§7341(f): the section covers procedure only; following it doesn’t make an improper reason valid. §7341(g): the member remains liable for dues, fees and charges incurred before the action.',
    ].join('\n'),
    applies: CA_NMBC,
    topics: ['discipline'],
    triggers: [[/\bexpel\w*|\bexpulsion|\bsuspen\w*|\bdisciplin\w*/i], [/\bterminat\w*/i, /\bmember/i], [/\bhearing\b/i, /\bmember/i]],
    url: leginfo('7341'), checkedAt: findlaw('7341'), verified: VERIFIED,
  },
  {
    key: 'ca_8330_8338',
    citation: 'California Corporations Code §§8330–8338',
    title: 'Members’ and directors’ rights to inspect records',
    summary: [
      'California Corporations Code §§8330, 8333, 8334 and 8338, plain-language summary, not the official text.',
      '§8330: for a purpose reasonably related to the member’s interests as a member, a member may inspect and copy the record of members’ names, addresses and voting rights on five business days’ prior written demand stating the purpose, or obtain a list of members entitled to vote for directors on written demand and payment of a reasonable charge (due within ten business days, or later as specified). Within ten business days the club may offer, in writing, a reasonable alternative that achieves the stated purpose without giving out the list.',
      '§8333: the accounting books and records and the minutes of the members, the board and board committees are open to inspection on a member’s written demand, at any reasonable time, for a purpose reasonably related to the member’s interests as a member.',
      '§8334: every director has the absolute right at any reasonable time to inspect and copy all books, records and documents and to inspect the physical properties.',
      '§8338: the membership list is a corporate asset. Without the board’s consent it may not be used to solicit money or property (other than to solicit votes in a club election), for a purpose the user doesn’t reasonably and in good faith believe benefits the club, for a commercial or competing purpose, or sold or purchased.',
    ].join('\n'),
    applies: CA_NMBC,
    topics: ['records'],
    triggers: [
      [/\binspect\w*/i], [/\b(membership|member|mailing)\s+(list|roster|directory)\b/i], [/\b(books|accounting records|financial records)\b/i, /\b(see|copy|copies|request|access|review)\b/i],
      [/\b(copy|copies|see|request|access)\b/i, /\bminutes\b/i, /\bmember/i],
    ],
    url: leginfo('8330'), checkedAt: findlaw('8330'), verified: VERIFIED,
  },
];

export type OrgLike = { state?: string | null; entity_form?: string | null };

/** Rules maintained for this club's state and entity form (empty when we have none). */
export function applicableStatutes(org: OrgLike): Statute[] {
  return STATUTES.filter((s) => s.applies.state === org.state && s.applies.entityForms.includes(String(org.entity_form ?? '')));
}

/** Do we maintain statutory rules for this club at all? */
export const statutesCovered = (org: OrgLike) => applicableStatutes(org).length > 0;

const matches = (s: Statute, text: string) => s.triggers.some((group) => group.every((re) => re.test(text)));

/** The statutory rules a question (or motion text) touches, most specific first. */
export function statutesFor(text: string, org: OrgLike, limit = 3): Statute[] {
  const hit = applicableStatutes(org).filter((s) => matches(s, text));
  const keys = new Set(hit.map((s) => s.key));
  return hit.filter((s) => !s.coveredBy || !keys.has(s.coveredBy)).slice(0, limit);
}

/* ---------------- motions ---------------- */

export type StatuteFlag = {
  key: string;
  citation: string;
  /** members_required: the board can't do this alone. review: may need more than the board; counsel confirms. */
  severity: 'members_required' | 'review';
  message: string;
  steps?: string[];
  /**
   * How the flag changes WHO DECIDES, not just what's noted: 'members' → the members decide and the
   * board can only recommend; 'members_maybe' → counsel must confirm before the board acts. Absent → the
   * decider is unchanged (a note for counsel).
   */
  decider?: 'members' | 'members_maybe' | 'review';
  /** The plain headline every screen leads with ("Member approval required"). */
  headline?: string;
  /** One or two sentences under the headline, with the citation. Same words in preflight, packet, Ask and MCP. */
  reason?: string;
};

/**
 * Statutory checks on a motion's subject matter, independent of the club's own thresholds.
 * Used by motion preflight: a bylaw amendment that authorizes a new membership class needs the
 * members whatever the board vote, so the subject is tested before any competing board thresholds.
 */
export function statutoryFlags(motion: { category: string; title?: string | null; body?: string | null }, org: OrgLike, elements?: ReadonlySet<string> | null): StatuteFlag[] {
  if (!statutesCovered(org)) return [];
  const text = `${motion.title ?? ''}. ${motion.body ?? ''}`;
  const out: StatuteFlag[] = [];
  // With material elements (elements.ts), the confirmed-or-suggested facts decide, not the wording:
  // a motion that creates a membership class is tested as one however it is phrased.
  const amendsBylaws = elements ? elements.has('bylaw_change') || elements.has('new_membership_class') || elements.has('member_voting_rights') || elements.has('membership_count') || motion.category === 'bylaw_amendment'
    : motion.category === 'bylaw_amendment' || (BYLAW.test(text) && AMEND.test(text));
  if (amendsBylaws) {
    const newClass = STATUTES.find((s) => s.key === 'ca_7150_new_class')!;
    const isNewClass = elements ? elements.has('new_membership_class') : matches(newClass, text);
    const touchesRights = elements ? elements.has('member_voting_rights') || elements.has('membership_count')
      : /\b(number of (members|memberships)|membership (cap|limit)|cap on (members|memberships)|reclassif\w*|cancel\w*\s+(the\s+)?memberships?|voting rights?|voting power|dissolution|redemption|transfer\w*\s+(of\s+)?memberships?)\b/i.test(text)
        || (/\bmember/i.test(text) && MEMBER_VOTE_CHANGE.test(text));
    if (isNewClass) {
      out.push({
        key: 'ca_7150_new_class', citation: newClass.citation, severity: 'members_required',
        message: 'California Corporations Code §7150(a)(4): authorizing a new class of membership is outside the board’s power to amend the bylaws on its own, even by a unanimous board vote. The members must approve it, and §7150(b)(6) also calls for class approval. Confirm the approvals with counsel.',
        decider: 'members', headline: 'Member approval required',
        reason: 'The board cannot authorize a new membership class independently (California Corporations Code §7150(a)(4)). Counsel must confirm applicable class voting requirements (§7150(b)).',
        steps: ['The board may approve sending the amendment to the members.', 'The members approve it (California Corporations Code §7150(a)(4)), including any class approval §7150(b)(6) requires.'],
      });
    } else if (touchesRights) {
      out.push({
        key: 'ca_7150', citation: 'California Corporations Code §7150', severity: 'review',
        message: 'California Corporations Code §7150(a): the board can’t amend the bylaws on its own if the change materially and adversely affects members’ voting, dissolution, redemption or transfer rights, changes the number of members authorized, or exchanges, reclassifies or cancels memberships. This amendment appears to touch one of those subjects. Confirm with counsel whether the members must approve it.',
        decider: 'members_maybe', headline: 'Member approval may be required',
        reason: 'This amendment appears to affect members’ voting, dissolution, redemption or transfer rights, the number of memberships, or how memberships are classified. The board can’t make those changes alone (California Corporations Code §7150(a)). Counsel must confirm whether the members must approve it before the board acts.',
      });
    }
  }
  // §7212: what no committee may be given, whatever the resolution says, and who may sit on one with board authority.
  // A delegation the statute forbids can't be adopted as written, so who decides isn't settled: Needs review.
  const delegates = motion.category === 'committee' || /\b(?:delegat\w*|authoriz\w*|empower\w*|give|gives|grant\w*)\b[^.;]{0,80}\bcommittee\b|\bcommittee\b[^.;]{0,80}\b(?:may|shall|will|to)\s+(?:have\s+(?:the\s+)?(?:power|authority)|act|approve|sign|fill|set|fix|amend|appoint)\b/i.test(text);
  const forbidden = /\b(fill\w*\s+(?:\w+\s+){0,2}vacanc\w*|amend\w*[^.]{0,30}by-?laws?|director\w*[^.]{0,20}compensation|compensation\s+(?:of|for)\s+directors|appoint\w*[^.]{0,30}committee)\b/i.exec(text);
  const nonDirectors = /\bnon-?directors?\b|\b(?:members?|people|persons|residents?)\s+who\s+(?:are|is)\s+not\s+directors\b|\bnot\s+on\s+the\s+board\b/i.test(text)
    && /\b(?:authority|power|approve|sign|contract\w*|spend|decide)\b/i.test(text) && !/\badvisory\b/i.test(text);
  if (delegates && /\bcommittee\b/i.test(text) && (forbidden || nonDirectors)) {
    out.push({
      key: 'ca_7212', citation: 'California Corporations Code §7212', severity: 'review',
      message: forbidden
        ? 'California Corporations Code §7212(a): a board committee can’t fill board vacancies, amend bylaws, fix directors’ compensation or appoint board committees, whatever the resolution says. Confirm the delegation with counsel.'
        : 'California Corporations Code §7212(b): a committee that exercises the board’s authority may include only directors. A committee with non-director members can only advise. Confirm the delegation with counsel.',
      decider: 'review', headline: 'Needs review: delegation the statute forbids',
      reason: forbidden
        ? `The motion would give a committee a power §7212(a) keeps with the full board (“${forbidden[0]}”). The delegation can’t take effect as written. Correct it, or have counsel confirm, before relying on the voting rule.`
        : 'The motion gives board authority to a committee that includes non-directors, which §7212(b) doesn’t allow. Make it advisory or directors-only, or have counsel confirm, before relying on the voting rule.',
    });
  }
  return out;
}
