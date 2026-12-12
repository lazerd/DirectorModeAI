import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '@/components/boardroom/Legal';

/*
 * DRAFT FOR ATTORNEY REVIEW. Written in plain English by the product team to describe how Boardroom
 * actually works today. It has not been reviewed by counsel; have a California attorney review it
 * (including the Corporations Code references and the succession and legal-hold procedures) before
 * relying on it. Keep it true to the product: if a practice here changes in code, change it here.
 * Public page: /boardroom is not behind the login wall and this page must stay public.
 */

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'How ClubMode Boardroom handles a club board’s records: who owns them, what is sent to AI services, exports, deletion and legal holds.',
  alternates: { canonical: '/boardroom/privacy' },
};

export default function BoardroomPrivacy() {
  return (
    <LegalPage
      title="Boardroom privacy"
      intro={<p>Boardroom keeps a private club’s board records: bylaws, rules, minutes, motions, votes, decisions, financials and the people who serve. This page explains who owns those records, who can see them, what we send to other companies, and what happens when a board changes or leaves.</p>}
    >
      <LegalSection title="The records belong to the club">
        <p>Everything a club puts into Boardroom belongs to the club, not to ClubMode and not to the individual director who typed it in. We hold it on the club’s behalf to run the service, and we don’t sell it, rent it or use it to advertise.</p>
        <p>Directors, officers and staff come and go; the club’s history stays. When someone’s term ends, their access ends with it, and the records they created stay with the club.</p>
        <p>No one using Boardroom, including the president or an administrator, can delete approved minutes, recorded decisions, votes or the audit trail. Mistakes are fixed by adding a new version or changing a decision’s status (for example, to rescinded), and the earlier record stays. Working material such as unapproved suggestions, board packet papers and planning entries can be changed or removed, and those changes are logged.</p>
      </LegalSection>

      <LegalSection title="What we collect">
        <ul>
          <li>Board members’ names, email addresses, offices and term dates, added by the club.</li>
          <li>The club’s governing documents, meeting records, motions, votes, decisions, assignments, financial statements and reserve figures.</li>
          <li>Questions people ask in Ask the Club, and the answers. Each person’s questions are shown only in their own Ask history: other directors, officers and administrators can’t see them in Boardroom, and they aren’t part of the club’s export. We keep them to run and support the service.</li>
          <li>An audit trail of who did what and when.</li>
          <li>Basic technical data needed to keep people signed in and the service secure.</li>
        </ul>
        <p>We don’t ask for members’ personal information beyond what the club chooses to include in its own records.</p>
      </LegalSection>

      <LegalSection title="Who can see what">
        <p>Access follows each person’s role and term. Directors see board records; finance pages go to roles the club allows; executive-session material is limited to directors entitled to see it. In a digital secret ballot, Boardroom stores who returned a ballot in one table and the choices in another, with no voter, time or other field connecting them. Boardroom shows only the totals, and the export keeps the two apart. No screen, report or export links a director to a choice. Because we operate the database, we can’t promise that no technical trace (such as the order rows were written) could ever be analyzed, so clubs that need a fully anonymous count can use a paper ballot, where Boardroom records only the totals and who counted them.</p>
      </LegalSection>

      <LegalSection id="ai" title="What is sent to AI services">
        <p><b>Boardroom’s own AI.</b> When a director uses Ask the Club or asks Boardroom to draft minutes, read bylaws or prepare a Treasurer’s Brief, the relevant records are sent to Anthropic, the company that makes Claude, through its commercial API. Under Anthropic’s commercial terms, that data isn’t used to train its models. Anthropic may keep it for a limited time for safety and abuse monitoring, as its terms describe.</p>
        <p><b>A director’s own ChatGPT or Claude.</b> A director can connect a personal AI assistant to Boardroom. When they do, what Boardroom returns to that assistant is then governed by that director’s own account and settings with OpenAI or Anthropic, including whether it can be used for training and how long it is kept. Disconnecting stops future access, but doesn’t remove what is already in the director’s AI account. Clubs should decide whether directors may use personal assistants with board records.</p>
        <p><b>Executive session.</b> Records marked as executive session (restricted) are never sent to any AI service, ours or a director’s own.</p>
        <p>The AI can read records to answer questions. It can’t vote, approve minutes or change a record.</p>
      </LegalSection>

      <LegalSection id="subprocessors" title="Companies that help us run Boardroom">
        <ul>
          <li><b>Supabase</b>: the database, sign-in and backups.</li>
          <li><b>Vercel</b>: hosting for the website and its servers.</li>
          <li><b>Anthropic</b>: the AI behind Ask the Club and Boardroom’s drafting tools.</li>
          <li><b>Resend</b>: sending email, such as invitations and vote reminders.</li>
        </ul>
        <p>Each gets only what it needs to do its part. We’ll update this list before adding a company that receives board records.</p>
      </LegalSection>

      <LegalSection title="Security">
        <p>The <Link href="/boardroom/security" className="underline">Boardroom security page</Link> explains in more detail who can see a club’s records, what goes to AI providers, ClubMode’s own access, and current limitations.</p>
        <ul>
          <li>Information travels over encrypted connections (HTTPS).</li>
          <li>Stored data is encrypted at rest by our database and hosting providers, and the database is backed up by Supabase.</li>
          <li>Access is checked on every request against the person’s role and term, and changes are recorded in an audit trail the club can export.</li>
          <li>Board votes are cast only by a signed-in director pressing a button, never by opening an email link.</li>
        </ul>
        <p>No system is perfectly secure. If we learn of a breach affecting a club’s records, we’ll tell the club’s administrators promptly and do what the law requires.</p>
      </LegalSection>

      <LegalSection id="export" title="Export, cancellation and deletion">
        <p>The president, the secretary or an administrator can download the club’s complete record at any time: bylaws and every version, rules, decisions and what replaced them, minutes, motions with every version and result, attendance, assignments, financials, reserves, people and terms, and the audit trail.</p>
        <p>If a club cancels, its records stay available for export for at least 90 days. Deletion is done by hand today: an officer of record asks in writing, we delete the club’s records from the live service, and copies age out of backups on the hosting provider’s normal schedule. We haven’t yet published a full retention and deletion schedule.</p>
      </LegalSection>

      <LegalSection id="succession" title="When a board changes">
        <p>New officers get access when the secretary or president adds them. If no one with administrator access is available (for example, the outgoing president has left and no one else was set up), the club can regain control this way:</p>
        <ul>
          <li>The club’s current president or secretary of record writes to us with a copy of the board resolution or minutes naming them, or a written authorization signed by two current officers.</li>
          <li>We confirm the request independently, using contact details for the club that we didn’t get from the request itself, and notify the existing administrators.</li>
          <li>Unless an existing administrator objects with good reason within five business days, we give administrator access to the officer named. Disputes between people who each claim to speak for the club are for the club to resolve; until they are, we keep the records unchanged and don’t delete anything.</li>
        </ul>
      </LegalSection>

      <LegalSection id="inspection" title="Inspection rights and requests for records">
        <p>California mutual benefit corporations have recordkeeping and inspection duties under the Corporations Code (sections 8330 to 8338). Directors have a broad right to inspect and copy the corporation’s books and records. Members have narrower rights, generally for a purpose reasonably related to their interests as members.</p>
        <p>The club, not ClubMode, decides and answers those requests. Boardroom helps by keeping records organized and exportable. If a member or anyone else asks us directly for a club’s records, we’ll send them to the club.</p>
      </LegalSection>

      <LegalSection id="legal-holds" title="Legal holds and legal demands">
        <p>If a club tells us in writing that its records are subject to a litigation hold, we suspend deletion of those records, including after cancellation, until the club releases the hold.</p>
        <p>If we receive a subpoena or other legal demand for a club’s records, we’ll tell the club before responding unless the law forbids it, so the club can respond or object itself.</p>
      </LegalSection>

      <LegalSection id="shutdown" title="If ClubMode stops offering Boardroom">
        <p>We’ll give clubs at least 90 days’ notice by email and keep the full export working throughout, so every club leaves with its complete record.</p>
      </LegalSection>

      <LegalSection title="Changes to this page">
        <p>If we change how board records are handled, we’ll update this page and tell club administrators about material changes before they take effect. See also the <Link href="/boardroom/terms" className="underline">Boardroom terms</Link>.</p>
      </LegalSection>
    </LegalPage>
  );
}
