import type { Metadata } from 'next';
import Link from 'next/link';
import TrackedVideo from './TrackedVideo';

/*
 * Shareable page for the 57-second Boardroom video (v2, 12/14/26), so Darrin can text one link.
 * The file is the small "email" encode (6 MB, 1080x1920) in public/boardroom. Public page: /boardroom is not
 * in the middleware's protectedPaths. Copy here reuses wording already approved on the landing page.
 */

export const metadata: Metadata = {
  title: 'Video',
  description: 'A one-minute look at ClubMode Boardroom.',
  alternates: { canonical: '/boardroom/video' },
  openGraph: {
    title: 'ClubMode Boardroom',
    description: 'A one-minute look at ClubMode Boardroom.',
    type: 'video.other',
    images: [{ url: 'https://clubmode.ai/boardroom/boardroom-video-poster.jpg', width: 1080, height: 1920 }],
    videos: [{ url: 'https://clubmode.ai/boardroom/boardroom-video.mp4', type: 'video/mp4', width: 1080, height: 1920 }],
  },
};

export default function BoardroomVideo({ searchParams }: { searchParams?: { r?: string | string[] } }) {
  const r = typeof searchParams?.r === 'string' ? searchParams.r : undefined;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center px-4 py-6 sm:py-10">
      <Link href="/boardroom" className="font-br-serif text-xl font-semibold text-[#0B1B2B]">ClubMode Boardroom</Link>
      <TrackedVideo r={r} />
    </main>
  );
}
