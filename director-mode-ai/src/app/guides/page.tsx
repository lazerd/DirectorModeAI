import type { Metadata } from 'next';
import Link from 'next/link';
import { GUIDES } from '@/lib/play/guides';

const INK = '#103c32', MUTED = '#6a7b71', PAPER = '#f4f5ef';
const title = 'Guides: running tennis socials, round robins and King of the Court';
const description = 'Practical how-tos for captains and club organizers: odd numbers, mixed levels, King of the Court, and keeping rotations fair.';

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: 'https://racquetsirl.com/guides' },
  openGraph: { title, description, url: 'https://racquetsirl.com/guides' },
};

export default function GuidesIndex() {
  return (
    <main className="min-h-screen" style={{ background: PAPER, color: INK }}>
      <div className="mx-auto max-w-2xl px-5 py-14">
        <Link href="/" className="text-[13px] font-semibold uppercase tracking-[2px]" style={{ color: MUTED }}>Racquets IRL</Link>
        <h1 className="mt-3 text-[34px] font-semibold leading-tight tracking-tight">Guides for organizers</h1>
        <p className="mt-3 text-[17px]" style={{ color: MUTED }}>How to run the night: fair rotations, odd numbers, mixed levels.</p>
        <ul className="mt-8 grid gap-3">
          {GUIDES.map((g) => (
            <li key={g.slug}>
              <Link href={`/guides/${g.slug}`} className="block rounded-3xl bg-white p-5 shadow-sm hover:shadow">
                <div className="text-[19px] font-semibold leading-snug">{g.title}</div>
                <p className="mt-1 text-[15px]" style={{ color: MUTED }}>{g.description}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
