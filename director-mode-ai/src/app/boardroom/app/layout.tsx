import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser, getSessionForSigninCode, ROLE_LABEL } from '@/lib/boardroom/access';
import { SigninCodeScreen } from '@/components/boardroom/SigninCode';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { BoardNav, OrgSwitcher, ActAsBar } from '@/components/boardroom/Shell';
import { markJoined } from '@/lib/boardroom/onboarding';
import { ResetSample } from '@/components/boardroom/AttachMissing';
import { OperatorReason } from '@/components/boardroom/SecurityClient';

// A persona who is both a director and an officer is labeled by the office.
const PERSONA_ORDER = ['president', 'vice_president', 'secretary', 'treasurer', 'gm', 'director'];

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect('/login?next=/boardroom/app');
  const s = await getSessionForSigninCode();
  // Two-step email verification (boardroom_024): until this device passes an emailed code, only the code screen. Every page and API
  // call below also gets no session until then (access.ts getSession).
  if (s?.signinCode?.required && !s.signinCode.passed) {
    return <SigninCodeScreen email={s.email} club={s.org.name} why={s.signinCode.why} />;
  }
  if (!s) {
    return (
      <main className="mx-auto max-w-xl px-6 py-24 text-center">
        <p className="font-br-serif text-3xl font-semibold">You’re not on a board yet.</p>
        <p className="mt-3 text-[#5C5A55]">You’re signed in as <b>{user.email}</b>. Ask your board secretary to add this email to your club’s Boardroom, or start one for your club.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/boardroom/start" className="rounded-lg bg-[#0B1B2B] px-4 py-2 text-sm font-semibold text-white">Start your club’s Boardroom</Link>
          <Link href="/boardroom" className="rounded-lg px-4 py-2 text-sm font-semibold ring-1 ring-[#D9D1C2]">About Boardroom</Link>
        </div>
      </main>
    );
  }
  if (s.realPerson && !s.org.is_demo) await markJoined(s.realPerson.id).catch(() => {});
  // ClubMode's own access to a real club: a reason first, logged in br_operator_access (the club's officers can read it).
  if (s.operator && !s.operator.reason) {
    return <main className="px-6 py-16"><OperatorReason club={s.org.name} others={s.orgs.filter((o) => o.id !== s.org.id)} /></main>;
  }
  let personas: { id: string; name: string; role: string }[] = [];
  if (s.org.is_demo && (s.can.owner || s.actingAs || s.roles.some((r) => r.role === 'guest' || r.role === 'admin'))) {
    const { data } = await getSupabaseAdmin().from('br_people').select('id, name, br_roles(role)').eq('org_id', s.org.id).eq('is_demo_persona', true).order('name');
    personas = (data ?? []).map((p: any) => ({ id: p.id, name: p.name, role: ROLE_LABEL[PERSONA_ORDER.find((k) => (p.br_roles ?? []).some((r: any) => r.role === k)) ?? ''] ?? '' }));
  }
  const rank = (k: string) => { const i = PERSONA_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  const roleText = s.roles.filter((r) => r.role !== 'committee_member').sort((x, y) => rank(x.role) - rank(y.role)).map((r) => ROLE_LABEL[r.role] ?? r.role).join(', ') || 'Member';

  return (
    <div className="flex min-h-screen">
      <aside data-print-hide className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col overflow-y-auto border-r border-[#E4DDD0] bg-[#0B1B2B] text-white lg:flex">
        <Link href="/boardroom/app" className="flex items-center gap-2.5 px-5 pb-4 pt-6">
          <Mark />
          <span className="leading-tight"><span className="block font-br-serif text-lg font-semibold">Boardroom</span><span className="block text-[13px] text-[#C9B48C]">by ClubMode</span></span>
        </Link>
        <div className="px-3"><OrgSwitcher orgs={s.orgs} current={s.org.id} /></div>
        <BoardNav finance={s.can.finance} security={s.can.manage || s.can.gm || s.can.vote || s.org.is_demo} />
        <div className="mt-auto border-t border-white/10 px-5 py-4 text-sm">
          <p className="font-semibold">{s.person.name}</p>
          <p className="text-white/65">{roleText}</p>
          <Link href="/boardroom/app/connect" className="mt-2 inline-block text-[#C9B48C] hover:underline">{s.org.is_demo ? 'See how Claude or ChatGPT works' : 'Connect Claude or ChatGPT'}</Link>
          <p className="mt-3 text-[13px] text-white/65"><Link href="/boardroom/privacy" className="hover:underline">Privacy</Link> · <Link href="/boardroom/security" className="hover:underline">Security</Link> · <Link href="/boardroom/terms" className="hover:underline">Terms</Link> · <Link href="/boardroom/support" className="hover:underline">Support</Link></p>
        </div>
      </aside>
      <div data-app-content className="min-w-0 flex-1 lg:pl-64">
        <div data-print-hide className="contents lg:hidden"><BoardNav finance={s.can.finance} security={s.can.manage || s.can.gm || s.can.vote || s.org.is_demo} mobile person={s.person.name} role={roleText} /></div>
        {/* The one place the sample disclaimer appears: a single line, with the explanation one tap away. */}
        {s.org.is_demo && (
          <div data-print-hide className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[#E3D2B0] bg-[#F3EAD9] px-4 py-1.5 text-sm text-[#6B4F22] sm:px-6 lg:px-8">
            <details className="group min-w-0 flex-1 basis-full sm:basis-0">
              <summary className="flex min-h-[44px] cursor-pointer sm:min-h-[36px] list-none flex-wrap items-center gap-x-2 [&::-webkit-details-marker]:hidden">
                <b className="font-semibold">{String(s.org.settings?.sample_label ?? 'Sample club — all records are fictional').replace(/\s+—\s+/, ': ')}.</b>
                <span className="text-[13px] underline underline-offset-2 group-open:hidden">About this sample</span>
                <span className="hidden text-[13px] underline underline-offset-2 group-open:inline">Hide</span>
              </summary>
              <p className="max-w-3xl pb-2 text-[13px] leading-relaxed">
                {s.org.settings?.demo_note ?? 'Fictional board members and records.'}
                {s.demoVisitor && !s.demoVisitor.startsWith('u:') && <> <ResetSample className="text-[#6B4F22]" /></>}
              </p>
            </details>
            {personas.length > 0 && <ActAsBar personas={personas} acting={s.actingAs ? s.person.id : null} />}
          </div>
        )}
        <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">{children}</main>
      </div>
    </div>
  );
}

function Mark() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="7" fill="#B08D57" />
      <path d="M8 22h16M10 22V13m4 9V13m4 9V13m4 9V13M7 12l9-5 9 5" stroke="#0B1B2B" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
