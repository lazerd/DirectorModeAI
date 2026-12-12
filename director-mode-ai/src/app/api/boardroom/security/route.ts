import { NextResponse } from 'next/server';
import { getSession, ROLE_LABEL, type Session } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { todayISO } from '@/lib/boardroom/boundary';
import { removeAccessNow, revokeConnector, saveAiPolicy } from '@/lib/boardroom/accessOps';
import { securityOpRefusal } from '@/lib/boardroom/security';

/**
 * Security & Access actions (12/12/26). Separate from /api/boardroom/act on purpose.
 *   ai_policy_set     president, secretary, GM or administrator. Audited (ai_permissions_set).
 *   connector_revoke  president, secretary or administrator, or the person themself. Audited (connector_revoked).
 *   access_remove     president, secretary or administrator; never yourself, never the last manager. preview: true
 *                     returns the plan for the confirm dialog. Audited (access_removed).
 * The same rules apply on the sample club (review 9): a regular director persona is refused, so the demo shows
 * exactly who controls these settings. An officer persona's actions there return a preview and nothing is written.
 */
export const dynamic = 'force-dynamic';

const actorOf = (s: Session) => ({ personId: s.realPerson?.id ?? null, email: s.email });
const who = (s: Session, self = false) => ({ manage: s.can.manage, gm: s.can.gm, self, demo: s.org.is_demo });
const SAMPLE_NOTE = 'This is the sample club, so nothing was saved. On your own club’s Boardroom this takes effect immediately.';

export async function POST(req: Request) {
  let b: any;
  try { b = await req.json(); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }); }
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in with the email your board secretary added.' }, { status: 401 });
  const db = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  try {
    if (b?.op === 'ai_policy_set') {
      const no = securityOpRefusal('ai_policy_set', who(s));
      if (no) return NextResponse.json({ error: no }, { status: 403 });
      const r = await saveAiPolicy(db, { org: s.org, actor: actorOf(s), input: { mode: b.mode, personal: b.personal }, nowIso });
      return NextResponse.json({ ...r, note: r.preview ? SAMPLE_NOTE : 'Saved. It applies to Ask the Club and to every connected assistant on their next request.' });
    }
    if (b?.op === 'connector_revoke') {
      const self = !!s.realPerson && s.realPerson.id === b.person_id;
      const no = securityOpRefusal('connector_revoke', who(s, self));
      if (no) return NextResponse.json({ error: no }, { status: 403 });
      const r = await revokeConnector(db, { orgId: s.org.id, isDemo: s.org.is_demo, actor: actorOf(s), personId: String(b.person_id ?? ''), nowIso });
      return NextResponse.json({ ...r, note: r.preview ? SAMPLE_NOTE : `${r.person}’s AI assistant is signed out of Boardroom (${r.tokens} sign-in token${r.tokens === 1 ? '' : 's'} revoked).` });
    }
    if (b?.op === 'access_remove') {
      const no = securityOpRefusal('access_remove', who(s));
      if (no) return NextResponse.json({ error: no }, { status: 403 });
      const preview = b.confirm !== true;
      const r = await removeAccessNow(db, { orgId: s.org.id, isDemo: s.org.is_demo, actor: actorOf(s), personId: String(b.person_id ?? ''), today: todayISO(), nowIso, preview, roleLabel: (k) => ROLE_LABEL[k] ?? k });
      if (r.blocked && !preview) return NextResponse.json({ error: r.plan.warnings.find((w) => w.startsWith('You can’t') || w.startsWith('They are the only')) ?? 'This can’t be done.', ...r }, { status: 400 });
      return NextResponse.json({ ...r, note: s.org.is_demo && !preview ? SAMPLE_NOTE : undefined });
    }
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (e: any) {
    console.error('[boardroom security]', b?.op, e?.message ?? e);
    return NextResponse.json({ error: e?.message ?? 'Something went wrong.' }, { status: 400 });
  }
}
