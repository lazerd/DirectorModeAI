import Link from 'next/link';
import { getAlertPrefs } from '@/lib/play/near';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Game emails', robots: { index: false } };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ink = '#103c32', muted = '#6a7b71';

export default async function AlertPrefs({ searchParams }: { searchParams: { t?: string; saved?: string } }) {
  const t = searchParams.t ?? '';
  const p = t ? await getAlertPrefs(t) : null;
  if (!p) return (
    <main className="mx-auto max-w-md px-6 py-20 text-center" style={{ color: ink }}>
      <h1 className="text-[28px] font-semibold tracking-tight">That link doesn&apos;t work</h1>
      <p className="mt-3 text-[16px]" style={{ color: muted }}>Use the link at the bottom of any game email.</p>
      <Link href="/play/near" className="mt-8 inline-block rounded-2xl px-5 py-3 font-semibold" style={{ background: '#d4ff49' }}>Find a game near me</Link>
    </main>
  );
  const on = new Set(p.days_ok ?? [0, 1, 2, 3, 4, 5, 6]);
  return (
    <main className="mx-auto max-w-md px-6 py-14" style={{ color: ink }}>
      <div className="text-[12px] font-semibold uppercase tracking-[2px]" style={{ color: muted }}>Racquets IRL</div>
      <h1 className="mt-2 text-[28px] font-semibold leading-tight tracking-tight">Your {p.sport} game emails</h1>
      <p className="mt-2 text-[15px]" style={{ color: muted }}>{p.email}{p.place_label ? ` · near ${p.place_label}` : ''}</p>
      {searchParams.saved && <p className="mt-4 rounded-xl px-4 py-3 text-[14px] font-semibold" style={{ background: '#d4ff49' }}>Saved.</p>}
      {p.stopped && !searchParams.saved && <p className="mt-4 rounded-xl bg-[#fbe9e5] px-4 py-3 text-[14px]">These are stopped. Saving below turns them back on.</p>}
      <form method="post" action="/api/p/alerts/prefs" className="mt-6">
        <input type="hidden" name="t" value={t} />
        <div className="text-[15px] font-semibold">Days I can play</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-[15px]" style={{ borderColor: '#dfe5da' }}>
              <input type="checkbox" name="days" value={i} defaultChecked={on.has(i)} />{d}
            </label>
          ))}
        </div>
        <div className="mt-6 text-[15px] font-semibold">How often</div>
        <label className="mt-2 flex items-start gap-2 text-[15px]"><input type="radio" name="digest" value="0" defaultChecked={!p.digest} className="mt-1" />As games come up (up to 3 a week, never at night)</label>
        <label className="mt-2 flex items-start gap-2 text-[15px]"><input type="radio" name="digest" value="1" defaultChecked={p.digest} className="mt-1" />One email Monday and Thursday mornings</label>
        <button className="mt-6 h-12 w-full rounded-2xl text-[16px] font-semibold text-white" style={{ background: ink }}>Save</button>
      </form>
      {!p.stopped && <p className="mt-6 text-center text-[14px]"><Link href={`/play/alerts/off?t=${t}`} className="underline" style={{ color: muted }}>Stop all game emails</Link></p>}
    </main>
  );
}
