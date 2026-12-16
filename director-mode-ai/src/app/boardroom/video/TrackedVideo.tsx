'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

/*
 * The video plus the sample-club button, reporting to /api/boardroom/video-event when the page was
 * opened from a tracked email link (?r=token). With no token nothing is sent, so texted and shared
 * links behave exactly as before. Each kind is reported at most once per page load.
 */

function report(r: string, kind: string) {
  const payload = JSON.stringify({ r, kind });
  try {
    if (navigator.sendBeacon?.('/api/boardroom/video-event', new Blob([payload], { type: 'text/plain' }))) return;
  } catch {}
  fetch('/api/boardroom/video-event', { method: 'POST', body: payload, keepalive: true }).catch(() => {});
}

export default function TrackedVideo({ r }: { r?: string }) {
  const sent = useRef(new Set<string>());
  const once = (kind: string) => {
    if (!r || sent.current.has(kind)) return;
    sent.current.add(kind);
    report(r, kind);
  };

  useEffect(() => {
    once('view');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <video
        className="mt-5 w-full rounded-2xl bg-[#0B1B2B] shadow-lg"
        style={{ aspectRatio: '9 / 16' }}
        src="/boardroom/boardroom-video.mp4"
        poster="/boardroom/boardroom-video-poster.jpg"
        controls
        playsInline
        preload="metadata"
        onPlay={() => once('play')}
        onEnded={() => once('complete')}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          // Count as complete at 95%, since some players stop a hair short of `ended`.
          if (v.duration && v.currentTime / v.duration >= 0.95) once('complete');
        }}
      />
      <Link
        href="/boardroom/demo"
        onClick={() => once('demo')}
        className="mt-6 inline-flex min-h-[48px] items-center rounded-lg bg-[#B08D57] px-6 text-base font-semibold text-white hover:bg-[#9A7843]"
      >
        Explore a sample club’s Boardroom
      </Link>
    </>
  );
}
