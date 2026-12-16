import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { effectiveVersions } from '@/lib/boardroom/knowledge';
import { Badge, Card, Empty, inputCls, PageHead, fmtDate, label, sentence } from '@/components/boardroom/kit';
import { DocUpload, RuleVerify, RulesExtract, ConflictForm } from '@/components/boardroom/GovernanceClient';
import KeepOutOfAi from '@/components/boardroom/KeepOutOfAi';
import { builtInAiAllowed } from '@/lib/boardroom/aiPolicy';

export const dynamic = 'force-dynamic';

export default async function Governance({ searchParams }: { searchParams: { s?: string; q?: string } }) {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const versions = await effectiveVersions(s.org.id);
  const vIds = versions.map((v: any) => v.id);
  const [{ data: sections }, { data: rules }, { data: docs }, { data: conflicts }, { data: history }] = await Promise.all([
    vIds.length ? db.from('br_sections').select('id, ref, heading, body, ord, version_id').in('version_id', vIds).order('ord') : Promise.resolve({ data: [] as any[] }),
    db.from('br_rules').select('*').eq('org_id', s.org.id).order('key'),
    db.from('br_documents').select('id, kind, title, ai_excluded, br_doc_versions(id, version_label, adopted_date, effective_from, effective_to)').eq('org_id', s.org.id),
    db.from('br_conflicts').select('person_id, year, disclosure, created_at, br_people(name)').eq('org_id', s.org.id).eq('year', new Date().getFullYear()),
    db.from('br_audit').select('action, created_at, seq, detail, br_people(name)').eq('org_id', s.org.id).order('created_at', { ascending: false }).order('seq', { ascending: false, nullsFirst: false }).limit(15),
  ]);
  const q = (searchParams.q ?? '').toLowerCase().trim();
  const list = (sections ?? []).filter((x) => !q || `${x.ref} ${x.body}`.toLowerCase().includes(q));
  const sel = (sections ?? []).find((x) => x.id === searchParams.s) ?? list[0];
  const mine = (conflicts ?? []).find((c) => c.person_id === s.person.id);
  const groups = new Map<string, typeof list>();
  for (const x of list) { const top = x.ref.split(' › ')[0]; groups.set(top, [...(groups.get(top) ?? []), x]); }

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Governance" title="Bylaws and rules" />
      {s.can.secretary && (sections ?? []).length === 0 && (
        <Card title="Start here: upload your bylaws">
          <p className="mb-4 text-sm text-[#5C5A55]">Upload the current bylaws as a PDF or Word file. Boardroom splits them into sections you can search, then finds the voting and approval rules (quorum, who approves what, notice) for the secretary to check. Articles, board policies and club rules can go in the same way afterwards.</p>
          <DocUpload docs={[]} aiOn={builtInAiAllowed(s.org)} />
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-5">
        <Card title="Governing documents" className="lg:col-span-2">
          <form className="mb-3"><input name="q" defaultValue={q} aria-label="Search the bylaws" placeholder="Search the bylaws…" className={inputCls} /></form>
          {list.length === 0 ? <Empty>No sections{q ? ' match' : ' yet. Upload your bylaws below'}.</Empty> : (
            <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
              {[...groups.entries()].map(([g, xs]) => (
                <div key={g}>
                  {/* A group that is just one section of the same name (the Preamble) gets one heading, not two. */}
                  {!(xs.length === 1 && xs[0].heading.trim().toLowerCase() === g.trim().toLowerCase()) && <p className="text-[13px] font-semibold text-[#7A5C2E]">{g}</p>}
                  <ul>{xs.map((x) => <li key={x.id}><a href={`?s=${x.id}${q ? `&q=${encodeURIComponent(q)}` : ''}`} className={`flex min-h-[44px] items-center rounded-md px-2 py-1.5 text-[15px] lg:min-h-[36px] ${sel?.id === x.id ? 'bg-[#F3EAD9] font-semibold' : 'hover:bg-[#FBF9F5]'}`}>{x.heading}</a></li>)}</ul>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title={sel ? sel.ref : 'Section'} className="lg:col-span-3">
          {sel ? <div className="max-h-[600px] overflow-y-auto whitespace-pre-wrap font-br-serif text-base leading-relaxed">{sel.body}</div> : <Empty>Pick a section.</Empty>}
          {versions.length > 0 && <p className="mt-4 text-[13px] text-[#6B675F]">In force today: {versions.map((v: any) => `${v.version_label}${v.adopted_date ? ` (adopted ${fmtDate(v.adopted_date)})` : ''}`).join(' · ')}</p>}
        </Card>
      </div>

      <Card title="Decision rules" action={s.can.secretary && versions[0] ? <RulesExtract versionId={versions[0].id} /> : null}>
        <p className="mb-4 text-[15px] text-[#55534E]">How each kind of action gets approved, with the exact bylaw words behind it. Motion preflight runs on these. A rule the AI found stays <i>unverified</i> until the secretary checks the quote.</p>
        <div className="grid gap-3 md:grid-cols-2">
          {(rules ?? []).map((r) => (
            <div key={r.id} className={`rounded-lg border p-4 ${r.params?.conflicts_with ? 'border-[#EFCFC6] bg-[#FFF8F6]' : 'border-[#EFE9DE]'}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-base font-semibold">{r.label}</p>
                <div className="flex flex-wrap justify-end gap-1">{r.params?.conflicts_with && <Badge tone="red">Conflict</Badge>}{r.status === 'verified' ? <Badge status="verified" /> : <Badge status="needs_review">Not verified</Badge>}</div>
              </div>
              <p className="text-[13px] text-[#6B675F]">{sentence(label(r.route))}</p>
              {r.quote && <p className="mt-2 font-br-serif text-[15px] italic text-[#2A3340]">“{r.quote}”</p>}
              <p className="mt-1 text-[13px] text-[#6B675F]">{r.section_ref}</p>
              {r.params?.note && <p className="mt-2 text-[13px] text-[#7A4F00]">{r.params.note}</p>}
              {s.can.secretary && r.status !== 'verified' && <RuleVerify id={r.id} />}
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Conflict of interest, ${new Date().getFullYear()}`}>
          {s.person.id && <ConflictForm current={mine?.disclosure ?? ''} />}
          <ul className="mt-4 space-y-2 text-sm">
            {(conflicts ?? []).map((c: any) => <li key={c.person_id}><b>{c.br_people?.name}</b>: {c.disclosure}</li>)}
          </ul>
          <p className="mt-3 text-[13px] text-[#6B675F]">Annual disclosures. A director with a conflict recuses on a motion; the vote engine counts recusals separately{s.org.state === 'CA' ? ' (California Corporations Code §7233 rules for self-dealing votes)' : ''}.</p>
        </Card>
        <div className="space-y-6">
          {s.can.secretary && (sections ?? []).length > 0 && <Card title="Upload a new version"><DocUpload docs={(docs ?? []).map((d) => ({ id: d.id, title: d.title }))} aiOn={builtInAiAllowed(s.org)} /></Card>}
          <Card title="Document history">
            {(docs ?? []).length > 0 && (
              <ul className="mb-3 space-y-2 border-b border-[#EFE9DE] pb-3 text-sm">
                {(docs ?? []).map((d: any) => <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1"><b>{d.title}</b><KeepOutOfAi kind="document" id={d.id} excluded={!!d.ai_excluded} canEdit={s.can.secretary || s.can.gm} /></li>)}
              </ul>
            )}
            <ul className="space-y-2 text-sm">
              {(docs ?? []).flatMap((d: any) => d.br_doc_versions.map((v: any) => <li key={v.id}><b>{d.title}</b> · {v.version_label} · effective {fmtDate(v.effective_from)}{v.effective_to ? ` to ${fmtDate(v.effective_to)}` : ' (current)'}</li>))}
            </ul>
          </Card>
          {s.can.manage && (
            <Card title="Audit trail">
              <ul className="space-y-1 text-[13px]">{(history ?? []).map((h: any, i) => <li key={i}><span className="text-[#6B675F]">{new Date(h.created_at).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Los_Angeles' })}</span> · {h.br_people?.name ?? 'Administrator'} · {sentence(label(h.action))}</li>)}</ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
