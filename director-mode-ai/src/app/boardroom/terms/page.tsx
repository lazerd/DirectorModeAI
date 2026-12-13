import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_CONTACT, LegalPage, LegalSection } from '@/components/boardroom/Legal';

/*
 * DRAFT FOR ATTORNEY REVIEW. Plain-English terms written by the product team to match how Boardroom
 * works today. Not yet reviewed by counsel: have a California attorney review it (liability, governing
 * law, succession, legal holds, records retention) before relying on it, and keep it in step with
 * /boardroom/privacy. Public page: must stay outside the login wall.
 */

export const metadata: Metadata = {
  title: 'Terms',
  description: 'The terms for ClubMode Boardroom: the club owns its records, how access and succession work, pricing, cancellation, export and legal holds.',
  alternates: { canonical: '/boardroom/terms' },
};

export default function BoardroomTerms() {
  return (
    <LegalPage
      title="Boardroom terms"
      intro={<p>These terms are an agreement between ClubMode and the club that uses Boardroom. The person who starts a club’s Boardroom confirms they are authorized by the club’s board to do so.</p>}
    >
      <LegalSection title="What Boardroom is">
        <p>Boardroom is software for a private club’s board: governing documents, meetings, motions and votes, the decision log, financial summaries, reserve planning and an assistant that answers questions from the club’s own records.</p>
        <p>Boardroom provides tools and information, not legal, tax or accounting advice. The board makes its own decisions. When Boardroom says what the bylaws require, it quotes the club’s documents and shows its source so directors can check; the club and its counsel remain responsible for how its rules are applied.</p>
      </LegalSection>

      <LegalSection title="The club owns its records">
        <p>The club keeps all rights in what it puts into Boardroom. The club lets us store, process and display those records only to provide the service to the club, including sending them to the companies listed in the <Link href="/boardroom/privacy#subprocessors" className="underline">privacy page</Link>.</p>
        <p>Records belong to the club, not to any individual officer. An officer’s access ends with their term or role, and leaving office doesn’t entitle anyone to remove or take the club’s history with them. Approved minutes, recorded decisions, votes and the audit trail can’t be deleted by any user; corrections are made by new versions or status changes that keep the earlier record.</p>
      </LegalSection>

      <LegalSection title="Accounts, roles and succession">
        <p>The club’s president, secretary or an administrator decides who has access and in what role. Each person is responsible for keeping their sign-in private.</p>
        <p>If the club loses administrator access, its current president or secretary of record can regain it with written board authorization, as described in <Link href="/boardroom/privacy#succession" className="underline">When a board changes</Link>. In a dispute over who speaks for the club, we may keep the records unchanged until the club resolves it.</p>
      </LegalSection>

      <LegalSection title="Using Boardroom responsibly">
        <ul>
          <li>Add only records the club is entitled to keep, and mark executive-session material as restricted.</li>
          <li>Don’t try to reach another club’s records, get around role limits, or disrupt the service.</li>
          <li>Votes in Boardroom are cast by signed-in directors. The AI assistant can read records but can’t vote, approve minutes or change records.</li>
          <li>If directors connect personal AI assistants, the club decides whether to allow it and is responsible for that choice; see <Link href="/boardroom/privacy#ai" className="underline">what is sent to AI services</Link>.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Price and billing">
        <p>Boardroom costs $99 a month or $1,000 a year for the whole club: the GM, the controller, every director and committees. A new club can set up before paying. Prices can change with at least 30 days’ notice, and a change applies from the next billing period.</p>
      </LegalSection>

      <LegalSection id="cancellation" title="Cancellation, export and deletion">
        <p>The club can cancel at any time. Service continues through the end of the period already paid for, monthly or annual, and then stops. Refunds aren’t automatic: for example, an annual plan cancelled in its first month keeps its service to the end of that paid year.</p>
        <p>The president, secretary or an administrator can export the club’s complete record at any time during service and for at least 90 days after service ends. Records aren’t deleted automatically at the end of that time: deletion is done by hand, on written request from an officer of record, unless a legal hold applies. We haven’t yet published a retention schedule. The <Link href="/boardroom/privacy#export" className="underline">privacy page</Link> says the same.</p>
      </LegalSection>

      <LegalSection title="Legal holds, inspection requests and legal demands">
        <p>If the club tells us in writing that its records are subject to a litigation hold, we won’t delete them until the club releases the hold. Requests from members or directors to inspect club records are the club’s to decide and answer. If we receive a legal demand for the club’s records, we’ll tell the club first unless the law forbids it.</p>
      </LegalSection>

      <LegalSection title="If ClubMode stops offering Boardroom">
        <p>We’ll give at least 90 days’ notice by email and keep the complete export available during that time.</p>
      </LegalSection>

      <LegalSection title="Availability and liability">
        <p>We work to keep Boardroom available and accurate, but it is provided as is, and we can’t promise it will never be interrupted or never make a mistake. The club should keep its own copies of important records; the export makes that easy.</p>
        <p>To the extent the law allows, ClubMode isn’t liable for indirect or consequential losses, and our total liability for any claim is limited to what the club paid for Boardroom in the 12 months before the claim. Nothing here limits liability that can’t be limited by law.</p>
      </LegalSection>

      <LegalSection title="Changes and governing law">
        <p>We’ll tell club administrators about material changes to these terms at least 30 days before they take effect. California law governs these terms. Questions go to <Link href="/boardroom/support" className="underline">Boardroom support</Link> or <a href={`mailto:${LEGAL_CONTACT}?subject=${encodeURIComponent('Boardroom terms')}`} className="underline">{LEGAL_CONTACT}</a>.</p>
      </LegalSection>
    </LegalPage>
  );
}
