import type { Metadata } from 'next';
import Link from 'next/link';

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

export default function BoardroomVideo() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center px-4 py-6 sm:py-10">
      <Link href="/boardroom" className="font-br-serif text-xl font-semibold text-[#0B1B2B]">ClubMode Boardroom</Link>
      <video
        className="mt-5 w-full rounded-2xl bg-[#0B1B2B] shadow-lg"
        style={{ aspectRatio: '9 / 16' }}
        src="/boardroom/boardroom-video.mp4"
        poster="/boardroom/boardroom-video-poster.jpg"
        controls
        playsInline
        preload="metadata"
      />
      <Link href="/boardroom/demo" className="mt-6 inline-flex min-h-[48px] items-center rounded-lg bg-[#B08D57] px-6 text-base font-semibold text-white hover:bg-[#9A7843]">Explore a sample club’s Boardroom</Link>
    </main>
  );
}
