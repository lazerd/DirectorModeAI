import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GUIDES, guideBySlug } from '@/lib/play/guides';

const INK = '#103c32', MUTED = '#6a7b71', PAPER = '#f4f5ef', LIME = '#d4ff49';

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const g = guideBySlug(params.slug);
  if (!g) return {};
  const url = `https://racquetsirl.com/guides/${g.slug}`;
  return { title: g.title, description: g.description, alternates: { canonical: url }, openGraph: { title: g.title, description: g.description, url, type: 'article' } };
}

export default function GuidePage({ params }: { params: { slug: string } }) {
  const g = guideBySlug(params.slug);
  if (!g) notFound();
  const setup = `/play/new?q=${encodeURIComponent(g.setup)}`;
  const others = GUIDES.filter((x) => x.slug !== g.slug);
  return (
    <main className="min-h-screen" style={{ background: PAPER, color: INK }}>
      <article className="mx-auto max-w-2xl px-5 py-14">
        <Link href="/guides" className="text-[13px] font-semibold uppercase tracking-[2px]" style={{ color: MUTED }}>Racquets IRL · Guides</Link>
        <h1 className="mt-3 text-[32px] font-semibold leading-tight tracking-tight">{g.title}</h1>
        <p className="mt-4 text-[18px] leading-relaxed">{g.intro}</p>
        {g.sections.map((s) => (
          <section key={s.h} className="mt-8">
            <h2 className="text-[22px] font-semibold leading-snug">{s.h}</h2>
            {s.p.map((p) => <p key={p.slice(0, 40)} className="mt-3 text-[17px] leading-relaxed">{p}</p>)}
          </section>
        ))}
        <section className="mt-10 rounded-3xl p-6" style={{ background: INK, color: '#fff' }}>
          <h2 className="text-[22px] font-semibold leading-snug">Or let Racquets IRL run it</h2>
          <p className="mt-2 text-[16px] leading-relaxed" style={{ color: '#cfe0d4' }}>One link for the group chat. Everyone&apos;s phone shows their court and partner each round, sit-outs rotate fairly, late arrivals join the next round, and you get to play too. No app, no login.</p>
          <a href={setup} className="mt-4 inline-block rounded-2xl px-5 py-3 text-[16px] font-semibold" style={{ background: LIME, color: INK }}>{g.setupLabel}</a>
        </section>
        <nav aria-label="More guides" className="mt-10">
          <div className="text-[13px] font-semibold uppercase tracking-[2px]" style={{ color: MUTED }}>More guides</div>
          <ul className="mt-2 grid gap-1">
            {others.map((o) => <li key={o.slug}><Link href={`/guides/${o.slug}`} className="text-[16px] underline underline-offset-4">{o.title}</Link></li>)}
          </ul>
        </nav>
      </article>
    </main>
  );
}
