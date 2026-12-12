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
 *   Confidential records ...... boundary.ts (retrieval filters), packet.ts (restricted items skipped), aiPolicy.ts NEVER_SHARED
 *   AI processing ............. ai.ts + extract.ts (Anthropic Messages API only; no Files API), aiPolicy.ts, mcp.ts
 *   Operator access ........... operatorLog.ts, access.ts operator gate, mcp.ts sess()
 *   Export .................... src/app/api/boardroom/export/route.ts (president, secretary, administrator)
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
        <p className="mt-3">Questions or a security concern: <Link href="/support" className="underline">Contact us</Link>.</p>
      </>}
    >
      <LegalSection id="access" title="Who can see your club’s records">
        <p>Your club adds its directors, officers and GM by email address. Each person signs in to ClubMode with that address, and Boardroom rebuilds their club, role and term from the club’s records on every page and every request.</p>
        <ul>
          <li>Each person sees what their role allows. For example, executive-session records are shown only to voting directors, and financial pages only to the roles that can see financials.</li>
          <li>A seat on another club’s board gives no access to your club’s records, and neither does the public demo login.</li>
          <li>Boardroom doesn’t offer two-factor authentication or single sign-on yet.</li>
        </ul>
      </LegalSection>

      <LegalSection id="leaving" title="When a director leaves">
        <p>Access that comes from a role ends automatically after the term end date your club records. Nobody has to remember to switch it off, and the club keeps everything that person contributed.</p>
        <p>For someone who leaves early, an officer can use <b>Remove access now</b> on the Security &amp; Access screen. It ends the person’s roles on that board today (recorded in the audit trail), refuses their next Boardroom request for that club, signs their AI assistant out of the Boardroom connector and revokes their calendar subscription link. It warns if they hold other roles or sit on another board.</p>
        <p>No software can reach files a director downloaded or information already saved in their email or their own AI account.</p>
      </LegalSection>

      <LegalSection id="confidential" title="How confidential records are handled">
        <ul>
          <li>Executive-session records, draft minutes, individual voting choices and unapproved financials are never sent to Boardroom’s AI or to a director’s connected assistant. Only vote counts are, and named votes are taken out of minutes and decision text first.</li>
          <li>Executive-session agenda items and motions are left out of board packets.</li>
          <li>Motions to discipline a member are always marked executive session.</li>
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
        <p>New clubs start with personal assistants turned off.</p>

        <p><b>Boardroom’s built-in AI.</b> Ask the Club, drafting (minutes, member notices, onboarding briefs), pulling decisions out of minutes and rules out of bylaws, suggesting a motion’s category, and reading a financial PDF whose layout can’t be read line by line send the relevant text to Anthropic’s Claude API. As of December 2026, Anthropic says it doesn’t use inputs or outputs from its commercial products, including the API, to train its models by default (<A href={L.anthropicTraining}>Anthropic: model training</A>). Anthropic does keep API data for a time: its standard policy deletes inputs and outputs within 30 days, with exceptions, including longer retention of content flagged for policy violations (<A href={L.anthropicRetention}>Anthropic: data retention</A>). We don’t have a zero-retention arrangement.</p>

        <p><b>A director’s own ChatGPT or Claude.</b> The connection is optional and read-only: an assistant can read what the director’s role and the club’s setting allow, and it can never vote or change a record. Whatever it reads is then handled under that person’s own account terms and settings, not ours. As of December 2026, the providers describe it this way:</p>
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
          <li>When it does open a real club through the application, Boardroom asks for a reason first and records who, which club, the page or action, the reason and the time. Calls through the AI connector are recorded the same way, without a reason. Your president, secretary and GM can read this log on the Security &amp; Access screen.</li>
          <li><b>That log does not capture direct database access</b>, such as through the database provider’s dashboard or administrative scripts. We don’t yet have an independent record of that.</li>
        </ul>
        <p>The companies that help run Boardroom are listed on the <Link href="/boardroom/privacy#subprocessors" className="underline">privacy page</Link>.</p>
      </LegalSection>

      <LegalSection id="export" title="Export and deletion">
        <p>Your club’s president, secretary or an administrator can download the club’s full record at any time, including the audit trail of activity in Boardroom, as a JSON file or table by table as CSV. Exporting doesn’t delete anything; we recommend keeping a current copy somewhere your club controls.</p>
        <p>We haven’t yet published a full retention and deletion schedule (covering backups, logs and Ask the Club history), and there is no self-service button to delete a club: deletion is done by us on an officer’s written request. The <Link href="/boardroom/privacy#export" className="underline">privacy page</Link> describes our cancellation commitment.</p>
      </LegalSection>

      <LegalSection id="limitations" title="Independent reviews and current limitations">
        <ul>
          <li>Boardroom has had no independent security audit, penetration test or SOC 2 examination.</li>
          <li>No two-factor authentication or single sign-on yet.</li>
          <li>No ClubMode data processing agreement for clubs yet.</li>
          <li>No published retention and deletion schedule yet.</li>
          <li>The operator-access log covers access through the application, not direct database access.</li>
        </ul>
        <p>We’d rather tell you this now than have your attorney find it later. If any of these matters to your club, <Link href="/support" className="underline">contact us</Link>.</p>
      </LegalSection>
    </LegalPage>
  );
}
