import { headers } from 'next/headers';
import { getSession } from '@/lib/boardroom/access';
import { Card, PageHead } from '@/components/boardroom/kit';
import { CopyUrl } from '@/components/boardroom/CopyUrl';
import { ConnectStatus } from '@/components/boardroom/ConnectStatus';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const TOOLS = [
  ['get_context', 'Who you are on the board, the next meeting, what’s waiting on you'],
  ['ask_the_club', 'A governance question answered from your records, quotes checked word for word'],
  ['search_rules · get_section · list_sections', 'The bylaws and policies in force (or on any past date)'],
  ['check_authority', 'Who can approve an action: board, unanimous consent, members, or management'],
  ['search_decisions · get_decision', 'The decision log and what replaced what'],
  ['search_minutes', 'Approved minutes only'],
  ['get_meeting · list_open_votes · list_my_actions', 'The agenda, votes waiting on you, your assignments'],
  ['get_brief · get_capital_plan · model_project · get_benchmarks', 'Treasurer’s Brief, reserves, project funding and peer clubs (finance roles)'],
];

export default async function Connect() {
  const s = await getSession();
  if (!s) return null;
  const h = headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'clubmode.ai';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const url = `${proto}://${host}/api/boardroom/mcp`;
  const { data: me } = s.realPerson ? await getSupabaseAdmin().from('br_people').select('mcp_connected_at, mcp_client').eq('id', s.realPerson.id).maybeSingle() : { data: null };
  return (
    <div className="space-y-6">
      <PageHead eyebrow="Your AI, your board" title="Connect Claude or ChatGPT" />
      <p className="max-w-3xl text-[#5C5A55]">Use the AI assistant you already use, with your club’s record behind it. Ask Claude or ChatGPT about the bylaws, past decisions, the agenda or the Treasurer’s Brief, and it answers from {s.org.name}’s own documents. It is read-only: voting and everything else stays here, on the website.</p>
      <Card title="Status"><ConnectStatus initialAt={me?.mcp_connected_at ?? null} initialClient={me?.mcp_client ?? null} demo={s.org.is_demo} /></Card>
      <Card title="Your connector address"><CopyUrl url={url} /><p className="mt-2 text-xs text-[#7A766C]">When it asks you to sign in, use <b>{s.realPerson?.email ?? s.email}</b>. You’ll get a 6-digit code by email. No password.</p></Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Claude">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>In Claude (web or desktop), open <b>Settings → Connectors</b>.</li>
            <li>Choose <b>Add custom connector</b>. Name it <b>ClubMode Boardroom</b> and paste the address above.</li>
            <li>Press <b>Connect</b>, enter your email, then the code we send.</li>
            <li>In any chat, ask: <i>“What does our board need to decide at the next meeting?”</i></li>
          </ol>
          <p className="mt-3 text-xs text-[#7A766C]">Claude through your employer (a Team or Enterprise plan)? Only its owner can add connectors there. Use a personal Claude account, or ask them to add this address.</p>
        </Card>
        <Card title="ChatGPT">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>In ChatGPT, open <b>Settings → Apps &amp; Connectors → Advanced</b> and turn on <b>Developer mode</b>.</li>
            <li>Under <b>Connectors</b>, choose <b>Create</b>. Name it <b>ClubMode Boardroom</b>, paste the address above, authentication <b>OAuth</b>.</li>
            <li>Sign in with your email and the code we send.</li>
            <li>In a chat, turn on the connector from the <b>+</b> menu and ask away.</li>
          </ol>
          <p className="mt-3 text-xs text-[#7A766C]">Developer mode needs a paid ChatGPT plan. On a work account (Business or Enterprise), your company’s ChatGPT admin may have to allow custom connectors first.</p>
        </Card>
      </div>
      <Card title="What your assistant can read">
        <ul className="divide-y divide-[#EFE9DE] text-sm">{TOOLS.map(([t, d]) => <li key={t} className="flex flex-wrap justify-between gap-2 py-2"><code className="text-xs text-[#7A5C2E]">{t}</code><span className="text-[#5C5A55]">{d}</span></li>)}</ul>
        <p className="mt-4 rounded-lg bg-[#FBF9F5] p-3 text-xs text-[#5C5A55]"><b>Never shared with any AI connector:</b> executive-session material, draft minutes, unapproved financials, and how any director voted. Each director connects with their own email, so the assistant sees only what that director can see.</p>
      </Card>
    </div>
  );
}
