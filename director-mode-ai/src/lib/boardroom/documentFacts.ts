import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { periodFacts, type DocFacts, type DocTargets, type Upload } from './documentChecklist';

/**
 * What the club has on file for each box of the document upload, read from its records. Used by the
 * upload page and by the setup checklist, so both say the same thing. Pure arithmetic is in
 * documentChecklist.ts.
 */

const current = <V extends { effective_to: string | null; created_at: string }>(vs: V[]) =>
  [...vs].sort((a, b) => Number(!!a.effective_to) - Number(!!b.effective_to) || b.created_at.localeCompare(a.created_at))[0] ?? null;

export async function documentFacts(orgId: string): Promise<{ facts: DocFacts; targets: DocTargets }> {
  const db = getSupabaseAdmin();
  const [{ data: docs }, { data: rules }, { data: periods }, { data: mins }, { data: refs }] = await Promise.all([
    db.from('br_documents').select('id, kind, title, br_doc_versions(id, version_label, effective_to, created_at, uploaded_by, source_file)').eq('org_id', orgId).in('kind', ['bylaws', 'articles', 'policy', 'rules']),
    db.from('br_rules').select('status').eq('org_id', orgId),
    db.from('br_fin_periods').select('id, label, status, period_start, period_end, source_file, source_note, created_at, revised_at, import_report').eq('org_id', orgId).order('period_end', { ascending: false }).order('created_at', { ascending: false }).limit(1),
    db.from('br_minutes').select('meeting_date, source_file, uploaded_by, created_at').eq('org_id', orgId).eq('status', 'approved').order('meeting_date', { ascending: true }).limit(2000),
    db.from('br_reference_docs').select('id, title, source_file, uploaded_by, created_at').eq('org_id', orgId).eq('kind', 'reserve_study').is('replaced_at', null).order('created_at', { ascending: false }).limit(1),
  ]);

  const docRows = ((docs ?? []) as any[]).map((d) => ({ ...d, cur: current((d.br_doc_versions ?? []) as any[]) })).filter((d) => d.cur);
  const latestOf = (kind: string) => docRows.filter((d) => d.kind === kind).sort((a, b) => b.cur.created_at.localeCompare(a.cur.created_at))[0] ?? null;
  const bylaws = latestOf('bylaws');
  const articles = latestOf('articles');
  const policies = docRows.filter((d) => d.kind === 'policy' || d.kind === 'rules');
  const period = (periods ?? [])[0] as any | undefined;
  const minutes = (mins ?? []) as any[];
  const lastUpload = [...minutes].filter((m) => m.source_file).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] ?? null;
  const reserve = (refs ?? [])[0] as any | undefined;

  const versionIds = [bylaws, articles, ...policies].filter(Boolean).map((d: any) => d.cur.id);
  // Counts, not rows: a long set of bylaws or a big statement can pass the API's 1,000-row page.
  const countLines = (statement: 'pl' | 'bs') => db.from('br_fin_lines').select('id', { count: 'exact', head: true }).eq('period_id', period.id).eq('statement', statement);
  const [secCounts, plCount, bsCount, { data: auditRows }] = await Promise.all([
    Promise.all(versionIds.map(async (id) => [id, (await db.from('br_sections').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('version_id', id)).count ?? 0] as const)),
    period ? countLines('pl') : Promise.resolve({ count: 0 }),
    period ? countLines('bs') : Promise.resolve({ count: 0 }),
    period ? db.from('br_audit').select('person_id, created_at').eq('org_id', orgId).eq('target', period.id).in('action', ['financials_imported', 'financials_revised', 'financials_added']).order('created_at', { ascending: false }).limit(1) : Promise.resolve({ data: [] as any[] }),
  ]);
  const sections = new Map<string, number>(secCounts);

  const personIds = Array.from(new Set([bylaws?.cur.uploaded_by, articles?.cur.uploaded_by, ...policies.map((p) => p.cur.uploaded_by), lastUpload?.uploaded_by, reserve?.uploaded_by, (auditRows ?? [])[0]?.person_id].filter(Boolean)));
  const { data: people } = personIds.length ? await db.from('br_people').select('id, name').eq('org_id', orgId).in('id', personIds) : { data: [] as any[] };
  const nameOf = (id: string | null | undefined) => ((people ?? []) as any[]).find((p) => p.id === id)?.name ?? null;
  const upload = (v: any): Upload => ({ file: v.source_file ?? null, at: v.created_at ?? null, by: nameOf(v.uploaded_by) });

  const counts = { pl: plCount.count ?? 0, bs: bsCount.count ?? 0 };
  const lastFin = (auditRows ?? [])[0] as any | undefined;

  const facts: DocFacts = {
    bylaws: bylaws ? { ...upload(bylaws.cur), label: `${bylaws.title}, ${bylaws.cur.version_label}`, sections: sections.get(bylaws.cur.id) ?? 0 } : null,
    rules: { found: (rules ?? []).length, verified: ((rules ?? []) as any[]).filter((r) => r.status === 'verified').length },
    articles: articles ? { ...upload(articles.cur), label: `${articles.title}, ${articles.cur.version_label}`, sections: sections.get(articles.cur.id) ?? 0 } : null,
    policies: policies.map((p) => ({ ...upload(p.cur), title: p.title, sections: sections.get(p.cur.id) ?? 0 })),
    period: period ? periodFacts(period, counts, nameOf(lastFin?.person_id), lastFin?.created_at ?? period.revised_at ?? period.created_at) : null,
    minutes: { approved: minutes.length, oldest: minutes[0]?.meeting_date ?? null, newest: minutes[minutes.length - 1]?.meeting_date ?? null, last: lastUpload ? upload(lastUpload) : null },
    reserve: reserve ? { ...upload(reserve), title: reserve.title } : null,
  };
  return {
    facts,
    targets: {
      bylawsId: bylaws?.id ?? null, articlesId: articles?.id ?? null,
      policies: policies.map((p) => ({ id: p.id, title: p.title, kind: p.kind })),
      period: period ? { label: period.label, period_start: String(period.period_start).slice(0, 10), period_end: String(period.period_end).slice(0, 10) } : null,
    },
  };
}
