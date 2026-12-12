import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_CONTACT, LegalPage, LegalSection, boardroomMailto } from '@/components/boardroom/Legal';

/*
 * Boardroom support and security contact (review 9). Boardroom pages link here, never to /support (that page is
 * for ClubMode and Racquets IRL). The address is ClubMode's existing support inbox (Legal.tsx LEGAL_CONTACT);
 * each link sets a Boardroom subject line so the message is routed as Boardroom. Public page: /boardroom is not
 * in the middleware's protectedPaths, and this page must stay public.
 * Don't promise response times, a security team or a bug bounty here: none is set up.
 */

export const metadata: Metadata = {
  title: 'Support',
  description: 'Contact ClubMode about Boardroom: help with your club’s Boardroom, a security concern, or an export or deletion request.',
  alternates: { canonical: '/boardroom/support' },
};

const TOPICS = [
  { subject: 'Boardroom support', title: 'Help with your club’s Boardroom', body: 'Setting up, importing bylaws or financials, adding directors, votes, or anything that isn’t working.' },
  { subject: 'Boardroom security concern', title: 'A security or privacy concern', body: 'Something that looks wrong about who can see your club’s records, a suspected account compromise, or a vulnerability you’ve found. Please don’t include confidential board records in the email.' },
  { subject: 'Boardroom records request', title: 'Export, cancellation or deletion', body: 'Deletion is done by hand, on written request from an officer of record of the club. Recovering administrator access follows the steps under “When a board changes” on the privacy page.' },
  { subject: 'Boardroom sales question', title: 'Thinking about Boardroom for your club', body: 'Pricing, a walkthrough, or questions your board or counsel want answered before you start.' },
];

export default function BoardroomSupport() {
  return (
    <LegalPage
      title="Boardroom support"
      intro={<p>Questions about ClubMode Boardroom go to ClubMode’s support inbox: <a href={boardroomMailto('Boardroom support')} className="underline">{LEGAL_CONTACT}</a>. Choose the topic below so your email arrives with the right subject line.</p>}
    >
      <LegalSection title="How can we help?">
        <ul className="!ml-0 !list-none space-y-4 [&_li]:!ml-0 [&_li]:!list-none">
          {TOPICS.map((t) => (
            <li key={t.subject} className="rounded-xl border border-[#E4DDD0] bg-white p-5">
              <p className="font-semibold text-[#0B1B2B]">{t.title}</p>
              <p className="mt-1 text-[15px] text-[#5C5A55]">{t.body}</p>
              <a href={boardroomMailto(t.subject)} className="mt-3 inline-flex min-h-[44px] items-center rounded-lg bg-[#0B1B2B] px-4 text-[15px] font-semibold text-white hover:bg-[#1A2F45]">Email us: “{t.subject}”</a>
            </li>
          ))}
        </ul>
      </LegalSection>

      <LegalSection title="Before you write">
        <ul>
          <li>Say which club you’re with and your role on the board.</li>
          <li>For a problem on a page, the page’s address and what you expected to see help us most.</li>
          <li>How Boardroom protects your club’s records, including what it doesn’t do yet, is on the <Link href="/boardroom/security" className="underline">security page</Link>. Cancellation, export and deletion are covered in the <Link href="/boardroom/privacy#export" className="underline">privacy page</Link> and <Link href="/boardroom/terms#cancellation" className="underline">terms</Link>.</li>
        </ul>
      </LegalSection>
    </LegalPage>
  );
}
