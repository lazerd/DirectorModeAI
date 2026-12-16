import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '@/components/boardroom/Legal';

/*
 * Public security page (12/12/26). Every sentence here must be literally true of the code today. Before changing a
 * claim, check the file named beside it. Never add: SOC 2, end-to-end encryption, zero retention, "only your club can
 * see", "we can't read it", "every access is logged", "100% secure".
 *
 *   Who can access ............ src/lib/boardroom/access.ts (getSession, sessionForEmail), boundary.ts capabilities()
 *   Leaving / remove now ...... access.ts + security.ts roleSurvivesRemoval, accessOps.ts removeAccessNow
 *   Confidential records ...... boundary.ts (retrieval filters), packet page (restricted items: neutral heading, nothing else), aiPolicy.ts NEVER_SHARED
 *   Discipline ................ act/route.ts motion_create (mustBeRestricted(category) || disciplineInText): recognized discipline is
 *                               forced restricted. Worded with "for example" so a further screening question keeps it true.
 *   AI processing ............. three channels, kept apart below: Ask (ask.ts gatherSources → retrieveForAi), drafting and
 *                               imports (generate.ts, extract.ts: the text provided, no retrieval filter), personal assistants
 *                               (mcp.ts + aiPolicy.ts connectorGate/filterConnectorRecords). Anthropic Messages API only; no Files API.
 *   Operator access ........... operatorLog.ts, access.ts operator gate, mcp.ts sess()
 *   Export .................... src/app/api/boardroom/export/route.ts (president, secretary, administrator)
 *   Contact ................... /boardroom/support (Legal.tsx LEGAL_CONTACT), never the Racquets IRL /support page
 * Provider policies were read on December 12, 2026 at the linked pages.
 */

const SECURITY_REVIEWED = 'December 12, 2026';

export const metadata: Metadata = {
  title: 'Security',
  description: 'How ClubMode Boardroom protects a club board’s records: who can see them, what happens when a director leaves, what goes to AI providers, ClubMode’s own access, and current limitations.',
  alternates: { canonical: '/boardroom/security' },
};

const L = {
  anthropicTraining: 'https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training',
  anthropicRetention: 'https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data',
  claudeConsumer: 'https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training',
  openaiApps: 'https://help.openai.com/en/articles/11487775-apps-in-chatgpt',
  openaiTraining: 'https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance',
};
const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="underline">{children}</a>;

export default function BoardroomSecurity() {
  return (
    <LegalPage
      title="Boardroom security"
      intro={<>
        <p>A plain account of how Boardroom protects a club board’s records today, including what it doesn’t do yet. Last reviewed {SECURITY_REVIEWED}.</p>
        <p className="mt-3">Questions or a security concern: <Link href="/boardroom/support" className="underline">contact Boardroom support</Link>.</p>
      </>}
    >
      <LegalSection id="access" title="Who can see your club’s records">
        <p>Your club adds its directors, officers and GM by email address. Each person signs in to ClubMode with that address, and Boardroom rebuilds their club, role and term from the club’s records on every page and every request.</p>
        <ul>
          <li>Each person sees what their role allows. For example, executive-session records are shown only to voting directors, and financial pages only to the roles that can see financials.</li>
          <li>A seat on another club’s board gives no access to your club’s records, and neither does the public demo login.</li>
          <li>Two-step email verification: after signing in, the president, GM and administrators get a 6-digit code by email before Boardroom opens. A club can require it for everyone, and any director can turn it on. A device is remembered for 30 days. Boardroom doesn’t offer single sign-on yet.</li>
        </ul>
      </LegalSection>

      <LegalSection id="leaving" title="When a director leaves">
        <p>Access that comes from a role ends automatically after the term end date your club records. Nobody has to remember to switch it off, and the club keeps everything that person contributed.</p>
        <p>For someone who leaves early, an officer can use <b>Remove access now</b> on the Security &amp; Access screen. It ends the person’s roles on that board today (recorded in the audit trail), refuses their next Boardroom request for that club, signs their AI assistant out of the Boardroom connector and revokes their calendar subscription link. It warns if they hold other roles or sit on another board.</p>
        <p>No software can reach files a director downloaded or information already saved in their email or their own AI account.</p>
      </LegalSection>

      <LegalSection id="confidential" title="How confidential records are handled">
        <ul>
          <li>When Ask the Club or a director’s connected assistant looks up the club’s records, records marked executive session, draft minutes, individual voting choices and unapproved financials are filtered out first. Only vote counts are retrieved, and named votes are taken out of minutes and decision text.</li>
          <li>A board packet shows an executive-session agenda item only as “Executive session item”, and only to people allowed to see executive session. Its title, papers and motion aren’t in the packet.</li>
          <li>A motion Boardroom recognizes as disciplining a member (for example from its wording, or because member discipline is chosen as the kind of action) is locked to executive session. Boardroom can’t recognize every confidential matter, so whoever proposes a motion should mark anything else confidential as executive session.</li>
        </ul>
        <p>These protections follow how a record is marked. Confidential details typed into an ordinary, open-session document or note can’t be recognized automatically, so mark sensitive matters executive session before entering them. And like any system that lets an authorized person read a record, Boardroom can’t stop someone from copying it into another service.</p>
      </LegalSection>

      <LegalSection id="ai" title="When information goes to an AI provider">
        <p><b>Your club chooses.</b> On the Security &amp; Access screen, the president, secretary or GM picks one of three settings, and Boardroom enforces it on its servers:</p>
        <ul>
          <li><b>Records only:</b> nothing is sent to an AI provider. Ask the Club, AI drafting and AI-read imports are turned off; bylaws, Excel and CSV imports still work because they are read without AI.</li>
          <li><b>Boardroom AI:</b> the built-in features below. Personal assistants can’t connect.</li>
          <li><b>Boardroom AI + personal assistants:</b> directors may also connect their own ChatGPT or Claude, limited to the kinds of records the club switches on (for example, bylaws and decisions but not financial statements).</li>
        </ul>
        <p>A new club starts on Records only. Any document, set of minutes, decision, agenda item, motion, board paper or reference file can also be marked “Keep out of AI”. Boardroom then never sends it to an AI, whatever the club’s setting, and a file uploaded with that box ticked is read without AI.</p>
        <p>New clubs start with personal assistants turned off.</p>

        <p>Information can reach an AI provider through three separate channels. Each is described on its own below.</p>

        <p><b>1. Ask the Club (Boardroom’s built-in AI, when someone asks a question).</b> Boardroom looks up the records relevant to the question, applying the filters described under confidential records and the asker’s own role, and sends the question with those records to Anthropic’s Claude API.</p>

        <p><b>2. Drafting and document import (Boardroom’s built-in AI, when someone chooses to process a document).</b> Drafting (minutes, member notices, onboarding briefs), pulling decisions out of minutes and rules out of bylaws, suggesting a motion’s category, and reading a financial PDF whose layout can’t be read line by line send the text being processed to Anthropic’s Claude API, as it was provided. The record filters above govern what Boardroom looks up; they don’t edit a document or notes someone chooses to process, so keep confidential material out of those, or choose Records only. Bylaws, Excel and CSV files are read without AI.</p>

        <p><b>How Anthropic handles channels 1 and 2.</b> As of December 2026, Anthropic says it doesn’t use inputs or outputs from its commercial products, including the API, to train its models by default (<A href={L.anthropicTraining}>Anthropic: model training</A>). Anthropic does keep API data for a time: its standard policy deletes inputs and outputs within 30 days, with exceptions, including longer retention of content flagged for policy violations (<A href={L.anthropicRetention}>Anthropic: data retention</A>). We don’t have a zero-retention arrangement.</p>

        <p><b>3. A director’s own ChatGPT or Claude (retrieval by a personal assistant).</b> This channel exists only if the club allows personal assistants and the director’s ChatGPT or Claude plan supports custom connectors. The connection is optional and read-only: the assistant can retrieve only what the director’s role and the club’s chosen categories allow, with the same record filters, and it can never vote or change a record. Whatever it reads is then handled under that person’s own account terms and settings, not ours. As of December 2026, the providers describe it this way:</p>
        <ul>
          <li><b>Personal ChatGPT (Free, Plus, Go, Pro):</b> OpenAI says it may use information accessed from apps to train its models if the “Improve the model for everyone” setting is on (<A href={L.openaiApps}>OpenAI: apps in ChatGPT</A>).</li>
          <li><b>ChatGPT Business, Enterprise and Edu:</b> OpenAI says it doesn’t use information accessed from apps to train models by default (<A href={L.openaiApps}>OpenAI: apps in ChatGPT</A>, <A href={L.openaiTraining}>OpenAI: model improvement</A>).</li>
          <li><b>Personal Claude (Free, Pro, Max):</b> Anthropic says raw content from connectors, including remote MCP servers like Boardroom, isn’t included in training data, but text copied directly into a conversation may be if the person allows their chats to be used (<A href={L.claudeConsumer}>Anthropic: consumer model training</A>).</li>
        </ul>
        <p>Disconnecting stops future access. It can’t erase what is already in someone’s chats, files or memory. Provider policies change; check the linked pages for the current terms.</p>
      </LegalSection>

      <LegalSection id="operator" title="ClubMode’s own access">
        <p><b>Yes, ClubMode can read your records.</b> Our database and hosting providers encrypt stored data, but ClubMode, not your club, holds the credentials, and our operator can read club records with database administrator access.</p>
        <ul>
          <li>Inside the Boardroom application, the ClubMode operator account sees only the fictional sample club unless a club adds that account to its own board.</li>
          <li>When it does open a real club through the application, Boardroom asks for a reason first and records who, which club, the page or action, the reason and the time. Calls through the AI connector are recorded the same way, without a reason. The club’s directors and GM can read this log on the Security &amp; Access screen.</li>
          <li><b>That log does not capture direct database access</b>, such as through the database provider’s dashboard or administrative scripts. We don’t yet have an independent record of that.</li>
        </ul>
        <p>The companies that help run Boardroom are listed on the <Link href="/boardroom/privacy#subprocessors" className="underline">privacy page</Link>.</p>
      </LegalSection>

      <LegalSection id="export" title="Export and deletion">
        <p>Your club’s president, secretary or an administrator can download the club’s full record at any time, including the audit trail of activity in Boardroom, as a JSON file or table by table as CSV. Exporting doesn’t delete anything; we recommend keeping a current copy somewhere your club controls.</p>
        <p>The president or an administrator can delete the club’s Boardroom from the Security &amp; Access screen. Every record is deleted at once, and we keep one line recording the deletion (the club’s name, when and by whom). Database backups at our hosting provider roll off on its schedule. We haven’t yet published a full retention schedule. After a club cancels, service continues through the paid period and its records stay exportable for at least 90 days after service ends. The <Link href="/boardroom/privacy#export" className="underline">privacy page</Link> has the details.</p>
      </LegalSection>

      <LegalSection id="limitations" title="Independent reviews and current limitations">
        <ul>
          <li>Boardroom has had no independent security audit, penetration test or SOC 2 examination.</li>
          <li>No single sign-on or authenticator-app option yet. Sign-in codes are sent by email.</li>
          <li>No ClubMode data processing agreement for clubs yet.</li>
          <li>No published retention schedule yet.</li>
          <li>The operator-access log covers access through the application, not direct database access.</li>
        </ul>
        <p>We’d rather tell you this now than have your attorney find it later. If any of these matters to your club, <Link href="/boardroom/support" className="underline">contact Boardroom support</Link>.</p>
      </LegalSection>
    </LegalPage>
  );
}
