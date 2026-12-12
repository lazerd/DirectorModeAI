import { headers } from 'next/headers';
import { getSession } from '@/lib/boardroom/access';
import { Card, PageHead } from '@/components/boardroom/kit';
import { CopyUrl } from '@/components/boardroom/CopyUrl';
import { ConnectStatus, ConnectorSetting } from '@/components/boardroom/ConnectStatus';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { connectorMode, CONNECTOR_MODES } from '@/lib/boardroom/boundary';
import { AssistantPreview, type PreviewReadiness } from '@/components/boardroom/AssistantPreview';
import { readinessFor } from '@/lib/boardroom/motions';
import { readinessLine } from '@/lib/boardroom/preflight';

export const dynamic = 'force-dynamic';

/**
 * Connect ChatGPT or Claude: short, plain steps for someone who has never added a connector.
 * Steps follow the providers' help pages as of December 2026:
 *   ChatGPT: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
 *   Claude:  https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
 */
const OPENAI_HELP = 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt';
const CLAUDE_HELP = 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp';

export default async function Connect() {
  const s = await getSession();
  if (!s) return null;
  const h = headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'clubmode.ai';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const url = `${proto}://${host}/api/boardroom/mcp`;
  const { data: me } = s.realPerson ? await getSupabaseAdmin().from('br_people').select('mcp_connected_at, mcp_client').eq('id', s.realPerson.id).maybeSingle() : { data: null };
  const mode = connectorMode(s.org);
  const off = mode === 'boardroom_only';
  const email = s.realPerson?.email ?? s.email;
  const preview = s.org.is_demo && !off ? await previewReadiness(s.org.id) : null;
  const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B1B2B] text-sm font-semibold text-white">{n}</span><span className="pt-0.5">{children}</span></li>
  );

  return (
    <div className="max-w-3xl space-y-6 text-[16px] leading-relaxed">
      <PageHead eyebrow="Optional" title={s.org.is_demo ? "See how ChatGPT and Claude work" : "Connect ChatGPT or Claude"} />
      <p className="text-[#3F3D39]">
        You don’t need to do this. Everything works inside Boardroom, including <a href="/boardroom/app/ask" className="font-semibold text-[#7A5C2E] underline">Ask the Club</a>.
        Connecting simply lets you ask your own ChatGPT or Claude about {s.org.name.replace(' (Sample)', '')}’s bylaws, decisions and next meeting from wherever you use it. It can read, never vote or change anything.
      </p>

      {off ? (
        <Card title="Your club keeps its records inside Boardroom">
          <p className="text-[#5C5A55]">{s.org.name} has chosen not to share board records with personal AI assistants. Please use Ask the Club inside Boardroom instead.</p>
        </Card>
      ) : s.org.is_demo ? (
        <>
          <p className="rounded-lg bg-[#FBF6EC] px-4 py-3 text-[#5C5A55]">This is the sample club, so there’s nothing to connect. Here’s what it looks like when a director connects on their own club.</p>
          <Card id="chatgpt" title="See how ChatGPT works"><AssistantPreview host="chatgpt" readiness={preview} /></Card>
          <Card id="claude" title="See how Claude works"><AssistantPreview host="claude" readiness={preview} /></Card>
          <Card title="What your assistant can read">
            <p className="text-[#5C5A55]">{CONNECTOR_MODES.find((m) => m.key === mode)?.detail} It sees only what the director’s own role can see.</p>
            <p className="mt-3 rounded-lg bg-[#FBF9F5] p-3 text-sm text-[#5C5A55]"><b>Never shared with any AI</b>, Boardroom’s own or yours: executive-session records, draft minutes, unapproved financials, and how any director voted.</p>
          </Card>
        </>
      ) : (
        <>
          <Card title="Is it connected?"><ConnectStatus initialAt={me?.mcp_connected_at ?? null} initialClient={me?.mcp_client ?? null} demo={s.org.is_demo} /></Card>

          <Card title="First, copy this address">
            <CopyUrl url={url} />
            <p className="mt-3 text-[#5C5A55]">You’ll paste it into ChatGPT or Claude. When it asks you to sign in, use <b>{email}</b>. We email you a 6-digit code. There’s no password.</p>
          </Card>

          <Card id="claude" title="Claude">
            <ol className="space-y-3">
              <Step n={1}>Open Claude on the web (claude.ai) or in the Claude desktop app.</Step>
              <Step n={2}>Click <b>Customize</b>, then <b>Connectors</b>.</Step>
              <Step n={3}>Click <b>+ Add</b>, then <b>Add custom connector</b>.</Step>
              <Step n={4}>Paste the address you copied and click <b>Continue</b>. Leave the sign-in choice as it is and click <b>Add</b>.</Step>
              <Step n={5}>Click <b>Connect</b>, enter your email, then the 6-digit code we send you.</Step>
              <Step n={6}>Start a new chat, click <b>+</b>, choose <b>Connectors</b> and switch on <b>ClubMode Boardroom</b>. Then ask, for example: <i>“What does our board decide at the next meeting?”</i></Step>
            </ol>
            <p className="mt-4 text-sm text-[#7A766C]">The free Claude plan allows one custom connector. If your Claude account comes through work (a Team or Enterprise plan), the account owner adds it under <b>Organization settings → Connectors</b>; you then click <b>Connect</b> under Customize → Connectors. <a href={CLAUDE_HELP} target="_blank" rel="noreferrer" className="underline">Claude’s help page</a></p>
          </Card>

          <Card id="chatgpt" title="ChatGPT">
            <ol className="space-y-3">
              <Step n={1}>On a computer, go to <b>chatgpt.com</b> and open <b>Plugins</b> (chatgpt.com/plugins). This isn’t available in the phone app.</Step>
              <Step n={2}>Click <b>+</b>, then <b>Add custom MCP server</b>.</Step>
              <Step n={3}>Name it <b>ClubMode Boardroom</b>. Under <b>Connection</b>, paste the address you copied. For sign-in, choose <b>OAuth</b>.</Step>
              <Step n={4}>Tick <b>I understand and want to continue</b>, click <b>Create as a plugin</b>, then install it. Sign in with your email and the 6-digit code we send.</Step>
              <Step n={5}>Start a new chat, type <b>@</b> and pick <b>ClubMode Boardroom</b>, then ask your question.</Step>
            </ol>
            <p className="mt-4 text-sm text-[#7A766C]">
              Whether you can add your own connector depends on your ChatGPT plan, and OpenAI changes this often. Right now OpenAI offers it on Business, Enterprise and Edu workspaces, where an admin or owner may need to add it for you.
              On a personal plan, look under <b>Settings → Apps → Advanced settings</b>; if there’s no way to add one, use Claude or Ask the Club instead. <a href={OPENAI_HELP} target="_blank" rel="noreferrer" className="underline">OpenAI’s help page</a>
            </p>
          </Card>

          <Card title="What your assistant can read">
            <p className="text-[#5C5A55]">{CONNECTOR_MODES.find((m) => m.key === mode)?.detail} It sees only what your own role can see.</p>
            <p className="mt-3 rounded-lg bg-[#FBF9F5] p-3 text-sm text-[#5C5A55]"><b>Never shared with any AI</b>, Boardroom’s own or yours: executive-session records, draft minutes, unapproved financials, and how any director voted.</p>
          </Card>
        </>
      )}

      <Card title="Before you connect: where the information goes">
        <ul className="list-disc space-y-2 pl-5 text-[#3F3D39]">
          <li>Whatever your assistant reads from Boardroom becomes part of your chat history in your own ChatGPT or Claude account, under that company’s privacy terms, not ours.</li>
          <li><b>ChatGPT (personal accounts):</b> OpenAI may use content from connected apps to train its models if your “Improve the model for everyone” setting is on. You can turn it off under Settings → Data controls.</li>
          <li><b>Claude:</b> Anthropic doesn’t train on what a connector returns by default, but anything you paste or type into a chat yourself may be included if your model-training setting is on.</li>
          <li><b>Disconnecting stops future access, nothing more.</b> When you disconnect, or your term on the board ends, your assistant can’t read anything new from Boardroom. It can’t erase what’s already in your past chats, files or memory; delete those in your ChatGPT or Claude account if you want them gone.</li>
        </ul>
      </Card>

      <Card title="Club setting: how much may personal AI read?">
        <ConnectorSetting initial={mode} canEdit={s.can.manage} demo={s.org.is_demo} />
      </Card>
    </div>
  );
}

/**
 * The sample conversation's "still missing" list: the same readiness check the board packet runs for
 * the court resurfacing motion. readinessFor counts this visitor's own sample papers (cookie), so a
 * visitor who attached the recommendation and the funding plan sees them as done. No sync: reading
 * this page never changes assignments. null if the motion isn't there (the preview then says it's an
 * example from before the papers were attached).
 */
async function previewReadiness(orgId: string): Promise<PreviewReadiness> {
  const { data: rows } = await getSupabaseAdmin().from('br_motions').select('id, title, body, category, amount_cents, params, status, method, meeting_id, restricted').eq('org_id', orgId).eq('status', 'open').eq('restricted', false).ilike('title', '%resurfac%').limit(1);
  const m = rows?.[0];
  if (!m) return null;
  const r = await readinessFor(orgId, { ...m, amount_cents: m.amount_cents == null ? null : Number(m.amount_cents) } as any).catch(() => null);
  if (!r) return null;
  return {
    open: r.items.filter((i) => i.state === 'missing' || i.state === 'not_confirmed').map((i) => ({ key: i.key, line: readinessLine(i), ownerName: i.ownerName ?? null })),
    done: r.items.filter((i) => i.state === 'met' && i.kind !== 'warning').map((i) => ({ key: i.key, label: i.label })),
  };
}
