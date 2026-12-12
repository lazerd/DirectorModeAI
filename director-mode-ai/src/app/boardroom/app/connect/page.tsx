import { headers } from 'next/headers';
import { getSession } from '@/lib/boardroom/access';
import { Card, PageHead, T, linkCls } from '@/components/boardroom/kit';
import { CopyUrl } from '@/components/boardroom/CopyUrl';
import { ConnectStatus, ConversationSwitch } from '@/components/boardroom/ConnectStatus';
import { aiPolicy, describePolicy } from '@/lib/boardroom/aiPolicy';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { connectorMode } from '@/lib/boardroom/boundary';
import { AssistantPreview, SetupSteps, type Host, type PreviewReadiness } from '@/components/boardroom/AssistantPreview';
import { readinessFor } from '@/lib/boardroom/motions';
import { readinessLine } from '@/lib/boardroom/preflight';

export const dynamic = 'force-dynamic';

/**
 * Connect AI: shows the experience first (two provider cards, an example conversation), then the
 * setup, then exactly what an assistant may and may never read. Real clubs get the real steps; the
 * sample club gets previews (visitors can't receive a sign-in code).
 * Steps are short and plain, for someone who has never added a connector.
 * Steps follow the providers' help pages as of December 2026:
 *   ChatGPT: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
 *   Claude:  https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
 */
const OPENAI_HELP = 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt';
const CLAUDE_HELP = 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp';

/**
 * "Last tested" per host and account type. A date goes here only after someone has connected that
 * exact combination end to end (add the connector, sign in with the emailed code, get an answer from
 * Boardroom) and recorded it. Nothing in the repo records such a test yet, so every entry is null and
 * the page says "Not yet tested on this plan". Format: 'December 12, 2026'.
 */
const LAST_TESTED: Record<Host, { plan: string; date: string | null }[]> = {
  chatgpt: [
    { plan: 'Business, Enterprise or Edu workspace', date: null },
    { plan: 'Personal plan (Plus or Pro)', date: null },
  ],
  claude: [
    { plan: 'Free', date: null },
    { plan: 'Pro or Max', date: null },
    { plan: 'Team or Enterprise', date: null },
  ],
};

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
  const demo = s.org.is_demo;
  const email = s.realPerson?.email ?? s.email;
  const preview = demo && !off ? await previewReadiness(s.org.id) : null;
  const club = s.org.name.replace(' (Sample)', '');
  const policy = aiPolicy(s.org);
  const pc = policy.personal;
  const officer = s.can.manage || s.can.gm;
  const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B1B2B] text-sm font-semibold text-white">{n}</span><span className="pt-0.5">{children}</span></li>
  );
  const link = `${linkCls} underline`;

  const PROVIDERS: { key: Host; name: string; need: string }[] = [
    { key: 'chatgpt', name: 'ChatGPT', need: 'A ChatGPT Business, Enterprise or Edu workspace, on a computer. Personal plans vary.' },
    { key: 'claude', name: 'Claude', need: 'Any Claude plan, on the web or desktop app. The free plan allows one custom connector.' },
  ];
  const Wordmark = ({ k }: { k: Host }) => k === 'chatgpt'
    ? <span className="inline-flex h-10 items-center rounded-lg bg-[#212121] px-3.5 text-[17px] font-semibold tracking-tight text-white">ChatGPT</span>
    : <span className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#F0EEE6] px-3.5 font-br-serif text-[18px] font-semibold text-[#1F1E1D] ring-1 ring-[#E4DDD0]"><span aria-hidden className="text-[#C2603F]">✻</span>Claude</span>;

  // What this club lets personal assistants read (aiPolicy.ts), so the table matches what the connector enforces.
  const shared = (on: boolean, note: string | null = null) => (on ? note : 'Not shared under your club’s setting');
  const can = [
    { what: 'Bylaws and approved rules', note: shared(pc.bylaws) },
    { what: 'Approved minutes', note: shared(pc.minutes) },
    { what: 'Decisions and tallies', note: shared(pc.decisions, 'Counts only') },
    { what: 'Approved financials', note: pc.fin_summaries || pc.fin_detailed ? `${pc.fin_detailed ? 'Summaries and statements' : 'Summaries only'}, for roles that see financials` : 'Not shared under your club’s setting' },
  ];
  const never = ['Executive sessions', 'Draft minutes', 'Individual voting choices', 'Unapproved financials'];

  return (
    <div className="max-w-4xl space-y-8 text-[16px] leading-relaxed">
      <div>
        <PageHead eyebrow="Connect AI" title="Bring your own AI into the boardroom." description="Connect your ChatGPT or Claude to your club’s records. Ask questions wherever you already work." />
        {!demo && !off && <div className="-mt-2 rounded-xl border border-[#E4DDD0] bg-white px-6 py-4"><ConnectStatus initialAt={me?.mcp_connected_at ?? null} initialClient={me?.mcp_client ?? null} demo={false} /></div>}
      </div>

      {off ? (
        <Card title="Your club keeps its records inside Boardroom">
          <p className="text-[#5C5A55]">{s.org.name} has chosen not to share board records with personal AI assistants. Please use <a href="/boardroom/app/ask" className={link}>Ask the Club</a> inside Boardroom instead.</p>
          {officer && <p className="mt-3 text-[#5C5A55]">As {s.can.manage ? 'an officer' : 'the GM'}, you can turn personal assistants on, and choose what they may read, under <a href="/boardroom/app/security#ai" className={link}>Security &amp; access</a>.</p>}
        </Card>
      ) : (
        <>
          {/* Three paths, so a director knows before starting whether they can do this alone. */}
          <section aria-labelledby="paths-h">
            <h2 id="paths-h" className={T.section}>Which of these is you?</h2>
            <ol className="mt-3 grid gap-4 md:grid-cols-3">
              <li className="flex flex-col rounded-xl border border-[#E4DDD0] bg-white p-5">
                <p className="text-[13px] font-semibold text-[#7A5C2E]">Path 1</p>
                <h3 className="mt-1 text-[17px] font-semibold text-[#0B1B2B]">Connect my personal account</h3>
                <p className="mt-2 flex-1 text-[15px] text-[#5C5A55]">You pay for ChatGPT or Claude yourself (Claude Free, Pro or Max; a personal ChatGPT plan that offers custom MCP servers). You add Boardroom on your own in a few minutes.</p>
                <p className="mt-3 flex flex-wrap gap-x-4 text-[15px] font-semibold"><a href="#setup-claude" className={link}>Claude steps</a><a href="#setup-chatgpt" className={link}>ChatGPT steps</a></p>
              </li>
              <li className="flex flex-col rounded-xl border border-[#E4DDD0] bg-white p-5">
                <p className="text-[13px] font-semibold text-[#7A5C2E]">Path 2</p>
                <h3 className="mt-1 text-[17px] font-semibold text-[#0B1B2B]">Ask my organization’s administrator</h3>
                <p className="mt-2 text-[15px] text-[#5C5A55]">Your ChatGPT or Claude comes through work, so someone else controls connectors:</p>
                <ul className="mt-2 flex-1 list-disc space-y-1.5 pl-5 text-[15px] text-[#5C5A55]">
                  <li><b>ChatGPT Business or Enterprise:</b> a workspace owner or admin decides whether members may add custom connectors, and may need to add and publish Boardroom for the workspace first.</li>
                  <li><b>Claude Team or Enterprise:</b> an organization owner adds it under <b>Organization settings → Connectors</b>. You then click <b>Connect</b> and sign in with your own email.</li>
                </ul>
                <p className="mt-3 text-[14px] text-[#6B675F]">{demo ? 'On your own club, send them the Boardroom address from this page.' : 'Send them the address under “First, copy this address” below. You still sign in as yourself.'}</p>
              </li>
              <li className="flex flex-col rounded-xl border border-[#E4DDD0] bg-white p-5">
                <p className="text-[13px] font-semibold text-[#7A5C2E]">Path 3</p>
                <h3 className="mt-1 text-[17px] font-semibold text-[#0B1B2B]">Use Ask the Club here</h3>
                <p className="mt-2 flex-1 text-[15px] text-[#5C5A55]">No outside account and no setup. Ask the same questions inside Boardroom and get the same quoted, checked answers.</p>
                <p className="mt-3 text-[15px] font-semibold"><a href="/boardroom/app/ask" className={link}>Open Ask the Club</a></p>
              </li>
            </ol>
          </section>

          <section aria-label="Choose your assistant" className="grid gap-6 md:grid-cols-2">
            {PROVIDERS.map((p) => (
              <div key={p.key} className="flex flex-col rounded-xl border border-[#E4DDD0] bg-white p-6">
                <Wordmark k={p.key} />
                <ul className="mt-5 divide-y divide-[#EFE9DE] border-y border-[#EFE9DE]">
                  <li><a href={`#conversation-${p.key}`} className="flex min-h-[48px] items-center justify-between gap-3 text-[16px] font-semibold text-[#0B1B2B] hover:text-[#7A5C2E]">See a conversation <span aria-hidden className="text-[#B08D57]">›</span></a></li>
                  <li><a href={`#setup-${p.key}`} className="flex min-h-[48px] items-center justify-between gap-3 text-[16px] font-semibold text-[#0B1B2B] hover:text-[#7A5C2E]">Setup instructions <span aria-hidden className="text-[#B08D57]">›</span></a></li>
                  <li><a href={`#requirements-${p.key}`} className="flex min-h-[48px] items-center justify-between gap-3 text-[16px] font-semibold text-[#0B1B2B] hover:text-[#7A5C2E]">Account requirements <span aria-hidden className="text-[#B08D57]">›</span></a></li>
                </ul>
                <p className="mt-4 text-[14px] text-[#6B675F]">{p.need}</p>
              </div>
            ))}
          </section>

          <section aria-labelledby="conv-h" className="scroll-mt-24">
            <span id="conversation-chatgpt" className="block scroll-mt-24" /><span id="conversation-claude" className="block scroll-mt-24" />
            <h2 id="conv-h" className={T.section}>What it looks like</h2>
            <p className="mb-4 mt-1 text-[#5C5A55]">{demo ? 'A director asks about the court resurfacing decision. The answer follows this sample club’s papers as they stand for you now.' : 'An example from the Boardroom sample club. Once you connect, your assistant answers the same way about ' + club + '.'}</p>
            <ConversationSwitch
              chatgpt={<AssistantPreview host="chatgpt" readiness={preview} context={demo ? 'sample' : 'real'} />}
              claude={<AssistantPreview host="claude" readiness={preview} context={demo ? 'sample' : 'real'} />} />
            <p className="mt-3 text-[14px] text-[#6B675F]">Your assistant only reads. It can’t vote, change a record or see anything your own role can’t.</p>
          </section>

          <section aria-labelledby="setup-h" className="space-y-4">
            <h2 id="setup-h" className={T.section}>Setup instructions</h2>
            {demo ? (
              <p className="rounded-lg border border-[#E3D2B0] bg-[#FBF7EE] px-4 py-3 text-[15px] text-[#5C5A55]">This is the sample club, so there’s nothing to connect. On your own club it takes four steps, once.</p>
            ) : (
              <Card title="First, copy this address">
                <CopyUrl url={url} />
                <p className="mt-3 text-[#5C5A55]">You’ll paste it into ChatGPT or Claude. When it asks you to sign in, use <b>{email}</b>. We email you a 6-digit code. There’s no password.</p>
              </Card>
            )}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card id="setup-chatgpt" title="ChatGPT" className="scroll-mt-24">
                {demo ? <SetupSteps host="chatgpt" /> : (
                  <ol className="space-y-3">
                    <Step n={1}>On a computer, go to <b>chatgpt.com</b> and open <b>Plugins</b> (chatgpt.com/plugins). This isn’t available in the phone app.</Step>
                    <Step n={2}>Click <b>+</b>, then <b>Add custom MCP server</b>. You don’t need to turn on Developer Mode first.</Step>
                    <Step n={3}>Name it <b>ClubMode Boardroom</b>. Under <b>Connection</b>, paste the address you copied. For sign-in, choose <b>OAuth</b>.</Step>
                    <Step n={4}>Tick <b>I understand and want to continue</b> and click <b>Create as a plugin</b>. Then <b>install</b> the plugin: it can’t be used until it’s installed. Sign in with your email and the 6-digit code we send.</Step>
                    <Step n={5}>Start a new chat, type <b>@</b> and pick <b>ClubMode Boardroom</b>, then ask your question.</Step>
                  </ol>
                )}
                <div id="requirements-chatgpt" className="mt-5 scroll-mt-24 border-t border-[#EFE9DE] pt-4">
                  <h3 className="text-[15px] font-semibold text-[#0B1B2B]">Account requirements</h3>
                  <p className="mt-1 text-[15px] text-[#5C5A55]">
                    Whether you can add your own connector depends on your ChatGPT plan, and OpenAI changes this often. Right now OpenAI offers it on Business, Enterprise and Edu workspaces, where an admin or owner may need to add it for you.
                    On a personal plan, open <b>Plugins</b>, click <b>+</b> and look for <b>Add custom MCP server</b>; if your plan doesn’t offer it, use Claude or Ask the Club instead. <a href={OPENAI_HELP} target="_blank" rel="noreferrer" className="underline">OpenAI’s help page</a>
                  </p>
                  <Tested host="chatgpt" />
                </div>
              </Card>
              <Card id="setup-claude" title="Claude" className="scroll-mt-24">
                {demo ? <SetupSteps host="claude" /> : (
                  <ol className="space-y-3">
                    <Step n={1}>Open Claude on the web (claude.ai) or in the Claude desktop app.</Step>
                    <Step n={2}>Click <b>Customize</b>, then <b>Connectors</b>.</Step>
                    <Step n={3}>Click <b>+ Add</b>, then <b>Add custom connector</b>.</Step>
                    <Step n={4}>Paste the address you copied and click <b>Continue</b>. Leave the sign-in choice as it is and click <b>Add</b>.</Step>
                    <Step n={5}>Click <b>Connect</b>, enter your email, then the 6-digit code we send you.</Step>
                    <Step n={6}>Start a new chat, click <b>+</b>, choose <b>Connectors</b> and switch on <b>ClubMode Boardroom</b>. Then ask, for example: <i>“What does our board decide at the next meeting?”</i></Step>
                  </ol>
                )}
                <div id="requirements-claude" className="mt-5 scroll-mt-24 border-t border-[#EFE9DE] pt-4">
                  <h3 className="text-[15px] font-semibold text-[#0B1B2B]">Account requirements</h3>
                  <p className="mt-1 text-[15px] text-[#5C5A55]">The free Claude plan allows one custom connector. If your Claude account comes through work (a Team or Enterprise plan), the account owner adds it under <b>Organization settings → Connectors</b>; you then click <b>Connect</b> under Customize → Connectors. <a href={CLAUDE_HELP} target="_blank" rel="noreferrer" className="underline">Claude’s help page</a></p>
                  <Tested host="claude" />
                </div>
              </Card>
            </div>
          </section>

          <section aria-labelledby="bound-h">
            <h2 id="bound-h" className={T.section}>What your assistant can read</h2>
            <p className="mb-4 mt-1 text-[#5C5A55]">It sees only what {demo ? 'the director’s' : 'your'} own role can see, within your club’s setting below.</p>
            <div className="overflow-hidden rounded-xl border border-[#E4DDD0] bg-white">
              <table className="w-full table-fixed text-left text-[15px]">
                <thead className="bg-[#FBF9F5] text-[14px]">
                  <tr><th scope="col" className="px-4 py-3 font-semibold text-[#2F5D45] md:px-6">✓ Can access, if permitted</th><th scope="col" className="border-l border-[#EFE9DE] px-4 py-3 font-semibold text-[#8E3A28] md:px-6">✕ Never shared</th></tr>
                </thead>
                <tbody className="divide-y divide-[#EFE9DE]">
                  {can.map((c, i) => (
                    <tr key={c.what} className="align-top">
                      <td className="px-4 py-3 md:px-6"><span className="text-[#0B1B2B]">{c.what}</span>{c.note && <span className="block text-[14px] text-[#6B675F]">{c.note}</span>}</td>
                      <td className="border-l border-[#EFE9DE] px-4 py-3 text-[#0B1B2B] md:px-6">{never[i]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[14px] text-[#6B675F]">Also the agenda, open votes (counts only) and assignments. The never-shared records are kept from every AI, Boardroom’s own included, whatever a person’s role or the club’s setting.</p>
          </section>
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

      <Card title="Club setting: what may personal AI read?">
        <p className="text-[#3F3D39]"><b>{describePolicy(policy)}.</b></p>
        <p className="mt-2 text-[14px] text-[#6B675F]">{officer ? <>Change it under <a href="/boardroom/app/security#ai" className={link}>Security &amp; access</a>.</> : 'The president, secretary or GM chooses this for the club.'} Whatever the setting, executive-session records, draft minutes, unapproved financials and how anyone voted are never shared with any AI.</p>
      </Card>

      <p className="border-t border-[#E4DDD0] pt-5 text-[15px] text-[#5C5A55]">Connecting is optional. Boardroom works fully without an outside assistant, and <a href="/boardroom/app/ask" className={link}>Ask the Club</a> answers the same questions right here.</p>
    </div>
  );
}

/** "Last tested" for each account type on this host: a date only where a real end-to-end test is recorded. */
function Tested({ host }: { host: Host }) {
  return (
    <dl className="mt-3 space-y-1 text-[14px]">
      {LAST_TESTED[host].map((t) => (
        <div key={t.plan} className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-[#3F3D39]">{t.plan}</dt>
          <dd className="text-[#6B675F]">{t.date ? `Last tested ${t.date}` : 'Not yet tested on this plan'}</dd>
        </div>
      ))}
    </dl>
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
