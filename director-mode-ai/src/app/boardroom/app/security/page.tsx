import Link from 'next/link';
import { getSession, ROLE_LABEL } from '@/lib/boardroom/access';
import { Badge, Card, Empty, PageHead, btnCls, fmtDate, fmtDateTime, linkCls } from '@/components/boardroom/kit';
import { AiPermissionsForm, RemoveAccess, RevokeConnection, SwitchToOfficer } from '@/components/boardroom/SecurityClient';
import { canRemoveAccess, canSeeSecurity, canViewSecurity, demoOfficerPersonas, securityOverview } from '@/lib/boardroom/securityServer';
import { describePolicy, financialAccessLabel, FREE_TEXT_CAUTION, NEVER_SHARED } from '@/lib/boardroom/aiPolicy';
import { OPERATOR_KIND_LABEL, SECURITY_READ_ONLY_NOTE, type OperatorKind } from '@/lib/boardroom/security';
import { RequireCodeForEveryone, SigninCodeSettings } from '@/components/boardroom/SigninCode';
import DeleteClub from '@/components/boardroom/DeleteClub';
import { userSecurity } from '@/lib/boardroom/signinCode';
import { requireAllSetting } from '@/lib/boardroom/signinCodePolicy';

export const dynamic = 'force-dynamic';

/**
 * Security & Access (12/12/26): the president, secretary, GM or an administrator sees who has access, what AI may
 * read, ClubMode's own access, and the last export, with the actions to change them. On the sample club every
 * action is a preview: nothing is saved.
 * Review 9: a voting director sees the same screen read-only, with no remove, revoke or AI-policy controls, on
 * real clubs and the sample club alike (the API refuses them too). On the sample club a visitor acting as a
 * regular director is offered the officer personas instead.
 */
export default async function SecurityPage() {
  const s = await getSession();
  if (!s) return null;
  const demo = s.org.is_demo;
  if (!canViewSecurity(s)) {
    return (
      <div className="max-w-2xl">
        <PageHead eyebrow="Administration" title="Security & access" />
        <Card><p className="text-[#5C5A55]">This page is for directors, the GM and administrators. You can read how Boardroom protects the club’s records on the <Link href="/boardroom/security" className={linkCls}>security page</Link>.</p></Card>
      </div>
    );
  }
  const o = await securityOverview(s);
  const r = o.review;
  // No sample-club override: the controls follow the role being viewed, exactly as on a real club.
  const officer = canSeeSecurity(s);
  const remover = canRemoveAccess(s);
  const officers = officer ? [] : await demoOfficerPersonas(s);
  // The sample club's people never connect a real assistant: show how the list looks, marked as sample.
  const sampleConnections = demo && !r.connections.length
    ? o.people.filter((p) => p.current).slice(0, 3).map((p, i) => ({ id: p.id, name: p.name, provider: i % 2 ? 'Claude' : 'ChatGPT', first: null as string | null, last: null as string | null, signedIn: false, current: true, sample: true }))
    : [];
  const connections = [...r.connections.map((c) => ({ ...c, sample: false })), ...sampleConnections];
  const requireAll = requireAllSetting(s.org.settings);
  const mySec = demo ? { epoch: 0, optIn: false } : await userSecurity(s.email);
  const canDelete = !demo && s.roles.some((x) => x.role === 'president' || x.role === 'admin');

  const rows: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: 'red' | 'green' | 'amber' }[] = [
    { label: 'Active directors', value: r.activeDirectors, note: `${r.current} people hold a current role` },
    { label: 'Former directors who can still open records', value: 0, tone: 'green', note: 'Boardroom checks each person’s term on every request, so an ended term opens nothing.' },
    { label: 'Leftover sign-ins of former people', value: r.leftovers.length, tone: r.leftovers.length ? 'amber' : 'green', note: r.leftovers.length ? (remover ? 'They open nothing, but you can revoke them below.' : 'They open nothing. The president, secretary or an administrator can revoke them.') : 'None.' },
    { label: 'Terms ending within 90 days', value: r.expiring.length },
    { label: 'Two-step email verification', value: demo ? 'Not used on the sample club' : requireAll ? 'Required for everyone' : 'Required for president, GM and administrators', note: demo ? undefined : 'After signing in, a 6-digit code is emailed before Boardroom opens. A device is remembered for 30 days.' },
    // The count is the list below, so the two always agree (on the sample club, its sample rows are counted and marked).
    { label: 'Personal AI connections', value: connections.length, note: [o.policy.mode === 'boardroom_ai_personal' ? 'Allowed by the club' : 'Turned off by the club', sampleConnections.length ? `${sampleConnections.length === connections.length ? 'all' : sampleConnections.length} sample, listed below` : null].filter(Boolean).join('; ') },
    { label: 'Financial records available to personal AI', value: financialAccessLabel(o.policy), note: o.policy.mode === 'boardroom_ai_personal' ? 'Only for people whose role can see financials.' : undefined },
    { label: 'Executive-session records available to any AI', value: 'Never', tone: 'green' },
    { label: 'ClubMode operator access, last 90 days', value: demo ? 'Not logged on the sample club' : o.operatorAccess.length ? `${o.operatorAccess.length} logged` : 'None logged', note: 'Access through the Boardroom application. Direct database access isn’t captured by this log.' },
    { label: 'Last club export', value: o.lastExport ? fmtDate(o.lastExport.at) : 'Never', note: o.lastExport?.by ? `by ${o.lastExport.by}` : undefined },
  ];

  return (
    <div className="max-w-5xl space-y-8 text-[16px] leading-relaxed">
      <PageHead eyebrow="Administration" title="Security & access" description="Who can open the club’s records, what AI may read, and ClubMode’s own access." >
        <Link href="/boardroom/app/people" className={btnCls('secondary')}>Review access</Link>
        <a href="#ai" className={btnCls('secondary')}>{officer ? 'Manage AI permissions' : 'AI permissions'}</a>
        {s.can.manage && <a href="/api/boardroom/export" className={btnCls('secondary')}>Download club archive</a>}
        {remover && <a href="#remove" className={btnCls('danger')}>Remove someone’s access</a>}
      </PageHead>
      {demo && officer && <p className="rounded-lg border border-[#E3D2B0] bg-[#FBF7EE] px-4 py-3 text-[15px] text-[#5C5A55]">Sample club: the figures come from its fictional board. Every button shows what would happen; nothing is saved.</p>}
      {!officer && (
        <div role="note" className="rounded-lg border border-[#E3D2B0] bg-[#FBF7EE] px-4 py-3 text-[15px] text-[#5C5A55]">
          <p><b className="text-[#0B1B2B]">Read-only.</b> {SECURITY_READ_ONLY_NOTE}{demo ? ' The figures come from the sample club’s fictional board.' : ''}</p>
          {demo && <SwitchToOfficer personas={officers} roleLabel={ROLE_LABEL} />}
        </div>
      )}

      <Card title="At a glance" padded={false}>
        <dl className="divide-y divide-[#EFE9DE]">
          {rows.map((x) => (
            <div key={x.label} className="grid gap-1 px-4 py-3 sm:grid-cols-[1fr_auto] sm:px-6">
              <dt><span className="text-[#0B1B2B]">{x.label}</span>{x.note && <span className="block text-[14px] text-[#6B675F]">{x.note}</span>}</dt>
              <dd className={`font-semibold tabular-nums ${x.tone === 'red' ? 'text-[#8E3A28]' : x.tone === 'amber' ? 'text-[#7A4F00]' : x.tone === 'green' ? 'text-[#2F5D45]' : 'text-[#0B1B2B]'}`}>{x.value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {r.leftovers.length > 0 && (
        <Card title="Leftover sign-ins of former people">
          <ul className="divide-y divide-[#EFE9DE]">
            {r.leftovers.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span><b>{x.name}</b> <span className="text-[14px] text-[#6B675F]">{[x.connector && 'AI connector sign-in', x.calendar && 'calendar link'].filter(Boolean).join(' and ')}</span></span>
                {remover && <RevokeConnection personId={x.id} name={x.name} />}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[14px] text-[#6B675F]">A former person’s calendar link shows no events. To revoke the calendar link too, choose them under Remove someone’s access now.</p>
        </Card>
      )}

      <Card title="Terms ending within 90 days">
        {r.expiring.length ? (
          <ul className="divide-y divide-[#EFE9DE]">
            {r.expiring.map((x, i) => <li key={`${x.id}-${i}`} className="flex flex-wrap justify-between gap-3 py-2.5"><span>{x.name} · {ROLE_LABEL[x.role] ?? x.role}</span><span className="text-[#6B675F]">ends {fmtDate(x.term_end)}</span></li>)}
          </ul>
        ) : <Empty>No terms end in the next 90 days.</Empty>}
        <p className="mt-3 text-[14px] text-[#6B675F]">Access from each role ends automatically after its end date. To change a date, go to <Link href="/boardroom/app/people?tab=terms" className={linkCls}>Terms &amp; succession</Link>.</p>
      </Card>

      <Card title="Personal AI connections">
        {connections.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[15px]">
              <thead className="text-[14px] text-[#6B675F]"><tr><th className="py-2 pr-4 font-semibold">Person</th><th className="py-2 pr-4 font-semibold">Assistant</th><th className="py-2 pr-4 font-semibold">First connected</th><th className="py-2 pr-4 font-semibold">Last connector call</th><th className="py-2 font-semibold"><span className="sr-only">Action</span></th></tr></thead>
              <tbody className="divide-y divide-[#EFE9DE]">
                {connections.map((c) => (
                  <tr key={c.id} className="align-top">
                    <td className="py-2.5 pr-4">{c.name} {c.sample && <Badge tone="brass" icon={false}>Sample</Badge>} {!c.current && <Badge tone="amber" icon={false}>Former</Badge>}</td>
                    <td className="py-2.5 pr-4">{c.provider}</td>
                    <td className="py-2.5 pr-4">{c.first ? fmtDate(c.first) : c.sample ? '—' : 'Not recorded'}</td>
                    <td className="py-2.5 pr-4">{c.last ? fmtDateTime(c.last) : '—'}{!c.sample && <span className="block text-[13px] text-[#6B675F]">{c.signedIn ? 'Signed in' : 'Sign-in expired or revoked'}</span>}</td>
                    <td className="py-2.5 text-right">{remover && <RevokeConnection personId={c.id} name={c.name} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No one has connected a personal assistant.</Empty>}
        <p className="mt-3 text-[14px] text-[#6B675F]">“Last connector call” is the last time their assistant reached Boardroom, including calls the club’s setting refused. Revoking signs the assistant out; the person can reconnect only while they hold a role and the club allows personal assistants. It can’t erase what is already in their AI account.</p>
      </Card>

      <Card id="ai" title="AI permissions" className="scroll-mt-24">
        <p className="mb-5 text-[15px] text-[#5C5A55]">Now: <b>{describePolicy(o.policy)}</b>.{o.lastPolicyChange && <> Last changed {fmtDate(o.lastPolicyChange.at)}{o.lastPolicyChange.by ? ` by ${o.lastPolicyChange.by}` : ''}.</>}{!o.policy.explicit && !demo && ' (Boardroom’s starting setting: personal assistants off.)'}</p>
        <AiPermissionsForm initial={{ mode: o.policy.mode, personal: o.policy.personal }} canEdit={officer} demo={demo} />
        <div className="mt-6 border-t border-[#EFE9DE] pt-5">
          <h3 className="text-[15px] font-semibold text-[#0B1B2B]">Never available to any AI, whatever the setting</h3>
          <ul className="mt-2 space-y-2">
            {NEVER_SHARED.map((n) => <li key={n.what} className="text-[15px]"><b>{n.what}.</b> <span className="text-[#5C5A55]">{n.how}</span></li>)}
          </ul>
          <p className="mt-3 text-[14px] text-[#6B675F]">{FREE_TEXT_CAUTION}</p>
        </div>
        <p className="mt-4 text-[14px] text-[#6B675F]">Every change is recorded in the audit trail. How providers handle what they receive: <Link href="/boardroom/security#ai" className={linkCls}>security page</Link>.</p>
      </Card>

      <Card id="signin" title="Two-step email verification" className="scroll-mt-24">
        {demo ? <Empty>The sample club doesn’t use sign-in codes. On your own club, the president, GM and administrators get a 6-digit code by email each time they sign in on a new device.</Empty> : (
          <>
            <SigninCodeSettings required={!!s.signinCode?.required} why={s.signinCode?.why ?? null} optIn={mySec.optIn} />
            <RequireCodeForEveryone initial={requireAll} canEdit={officer} />
            <p className="mt-4 text-[14px] text-[#6B675F]">Sign-in codes protect the Boardroom website. Removing someone, ending their last role in Boardroom, or deleting the club ends their sign-ins and forgets their remembered devices at once. A director’s ChatGPT or Claude connection signs in separately, with its own emailed code, and can be revoked above.</p>
          </>
        )}
      </Card>

      <Card id="data" title="What happens to our data" className="scroll-mt-24">
        <ul className="space-y-3 text-[15px] text-[#3A3833]">
          <li><b>While you use Boardroom.</b> Your club’s records are kept in Boardroom’s database. Uploaded files are read into text when you upload them; the file itself isn’t kept.</li>
          <li><b>If you delete the club.</b> Every record is deleted at once: documents, minutes, decisions, meetings, motions and votes, financials, people and the audit trail. Connector sign-ins for people who aren’t on another club’s board are revoked. We keep one line saying the club was deleted, when and by whom, with none of its contents, and ClubMode is told by email.</li>
          <li><b>AI.</b> When your club uses Boardroom’s AI, the question and the records it needs are sent to Anthropic’s API. Under Anthropic’s standard terms, API inputs and outputs are generally deleted within 30 days (with some exceptions, for example where the law requires keeping them or for policy violations), and they aren’t used to train models by default. Records marked “Keep out of AI” and executive-session records are never sent. If your club lets directors connect their own ChatGPT or Claude, what those assistants read is handled under that director’s own account with OpenAI or Anthropic.</li>
          <li><b>Backups.</b> Our hosting provider keeps database backups, which roll off on the provider’s backup schedule. A deleted club can remain in those backups until they roll off; we don’t restore a deleted club from them.</li>
        </ul>
        {s.can.manage && <p className="mt-4 text-[15px]"><a href="/api/boardroom/export" className={linkCls}>Export everything first</a> <span className="text-[#6B675F]">(the club archive: bylaws and every version, minutes, decisions, motions and votes, financials and the audit trail)</span></p>}
        {canDelete && (
          <div className="mt-5 border-t border-[#EFE9DE] pt-4">
            <h3 className="mb-2 text-[15px] font-semibold text-[#0B1B2B]">Delete our club</h3>
            <DeleteClub club={s.org.name} />
          </div>
        )}
        {!demo && !canDelete && <p className="mt-4 text-[14px] text-[#6B675F]">The president or an administrator can delete the club’s Boardroom.</p>}
      </Card>

      <Card title="ClubMode operator access, last 90 days">
        {demo ? <Empty>Operator access is logged on real clubs only. The sample club is fictional.</Empty> : o.operatorAccess.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[15px]">
              <thead className="text-[14px] text-[#6B675F]"><tr><th className="py-2 pr-4 font-semibold">When</th><th className="py-2 pr-4 font-semibold">Who</th><th className="py-2 pr-4 font-semibold">Page or action</th><th className="py-2 font-semibold">Reason given</th></tr></thead>
              <tbody className="divide-y divide-[#EFE9DE]">
                {o.operatorAccess.map((a, i) => (
                  <tr key={i} className="align-top">
                    <td className="py-2 pr-4 whitespace-nowrap">{fmtDateTime(a.created_at)}</td>
                    <td className="py-2 pr-4">{a.operator_email}<span className="block text-[13px] text-[#6B675F]">{OPERATOR_KIND_LABEL[a.operator_kind as OperatorKind] ?? a.operator_kind}</span></td>
                    <td className="py-2 pr-4">{a.action ?? a.path ?? '—'}</td>
                    <td className="py-2">{a.reason ?? <span className="text-[#6B675F]">{a.action?.startsWith('connector:') ? 'AI connector (no reason prompt)' : 'None'}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No ClubMode operator access through the application in the last 90 days.</Empty>}
        <p className="mt-3 text-[14px] text-[#6B675F]">This log covers ClubMode’s access through the Boardroom application and AI connector. It does not capture direct database access (for example through the database provider’s dashboard or administrative scripts).</p>
      </Card>

      <Card id="remove" title="Remove someone’s access now" className="scroll-mt-24">
        {remover ? (
          <>
            <p className="mb-4 text-[15px] text-[#5C5A55]">For a resignation or removal that can’t wait for the term end date. You’ll see exactly what changes before anything happens.</p>
            <RemoveAccess people={o.people.filter((p) => p.current || r.leftovers.some((x) => x.id === p.id))} demo={demo} roleLabel={ROLE_LABEL} />
          </>
        ) : <p className="text-[15px] text-[#5C5A55]">The president, secretary or an administrator can remove someone’s access.</p>}
        {o.recentRemovals.length > 0 && (
          <div className="mt-5 border-t border-[#EFE9DE] pt-4">
            <h3 className="text-[15px] font-semibold">Recent removals and revocations</h3>
            <ul className="mt-2 space-y-1 text-[14px] text-[#5C5A55]">
              {o.recentRemovals.map((x, i) => <li key={i}>{fmtDateTime(x.at)}: {x.kind === 'access_removed' ? 'access removed' : 'AI connection revoked'} for {x.person ?? 'someone'}{x.by ? ` by ${x.by}` : ''}</li>)}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
}
