import Link from 'next/link';
import type { ReactNode } from 'react';

/** Shared frame for Boardroom's own privacy and terms pages: ivory paper, plain headings, readable measure. */

export const LEGAL_UPDATED = 'December 12, 2026';
/** ClubMode's existing support inbox (also used by /support, /privacy, /terms). Boardroom pages send it with a Boardroom subject. */
export const LEGAL_CONTACT = 'hello@clubmode.ai';
/** A mailto for Boardroom with a subject line, so a Boardroom message is never mistaken for another product's. */
export const boardroomMailto = (subject: string) => `mailto:${LEGAL_CONTACT}?subject=${encodeURIComponent(subject)}`;

export function LegalPage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F7F4EE] text-[#0B1B2B]">
      <header className="bg-[#0B1B2B] text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <Link href="/boardroom" className="flex items-center gap-2.5">
            <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden><rect x="1" y="1" width="30" height="30" rx="7" fill="#B08D57" /><path d="M8 22h16M10 22V13m4 9V13m4 9V13m4 9V13M7 12l9-5 9 5" stroke="#0B1B2B" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span className="font-br-serif text-lg font-semibold">Boardroom</span><span className="text-sm text-[#C9B48C]">by ClubMode</span>
          </Link>
          <nav className="flex gap-5 text-sm text-white/75">
            <Link href="/boardroom/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/boardroom/security" className="hover:text-white">Security</Link>
            <Link href="/boardroom/terms" className="hover:text-white">Terms</Link>
            <Link href="/boardroom/support" className="hover:text-white">Support</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-14">
        <h1 className="font-br-serif text-4xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-[#6B675F]">Last updated {LEGAL_UPDATED}</p>
        <div className="mt-6 text-lg leading-relaxed text-[#3A3833]">{intro}</div>
        <div className="mt-4">{children}</div>
        <p className="mt-14 border-t border-[#E4DDD0] pt-6 text-sm text-[#6B675F]">
          Questions: <Link href="/boardroom/support" className="underline">Boardroom support</Link> or <a href={boardroomMailto('Boardroom question')} className="underline">{LEGAL_CONTACT}</a>. These pages cover ClubMode Boardroom. ClubMode’s other products have their own <Link href="/privacy" className="underline">privacy policy</Link> and <Link href="/terms" className="underline">terms</Link>.
        </p>
      </main>
    </div>
  );
}

export function LegalSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-10">
      <h2 className="font-br-serif text-2xl font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 text-[16px] leading-relaxed text-[#3A3833] [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">{children}</div>
    </section>
  );
}
