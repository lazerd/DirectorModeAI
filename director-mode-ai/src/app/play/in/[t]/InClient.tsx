'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { setKey } from '@/components/play/shared';

/** R4: the email's "I'm in". Joins once (POST), stores the player key, then shows the game with "You're in" + undo. */
export default function InClient({ token }: { token: string }) {
  const router = useRouter();
  const ran = useRef(false);
  const [msg, setMsg] = useState<{ text: string; code?: string } | null>(null);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    (async () => {
      const r = await fetch('/api/p/in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: token }) })
        .then((x) => x.json()).catch(() => ({ error: 'No connection. Try again.' }));
      if (r.playerKey && r.code) { setKey(r.code, r.playerKey); router.replace(`/p/${r.code}?in=email`); return; }
      if (r.needName && r.code) { router.replace(`/p/${r.code}`); return; }
      setMsg({ text: r.error || 'That didn’t work.', code: r.code });
    })();
  }, [token, router]);
  return (
    <main className="mx-auto max-w-md px-6 py-20 text-center" style={{ color: '#103c32' }}>
      {!msg ? (
        <p className="flex items-center justify-center gap-2 text-[17px]"><Loader2 className="h-5 w-5 animate-spin" />Getting you in…</p>
      ) : (
        <>
          <h1 className="text-[26px] font-semibold tracking-tight">{msg.text}</h1>
          <Link href={msg.code ? `/p/${msg.code}` : '/play/near'} className="mt-8 inline-block rounded-2xl px-5 py-3 font-semibold" style={{ background: '#d4ff49' }}>{msg.code ? 'Open the game' : 'Find a game near me'}</Link>
        </>
      )}
    </main>
  );
}
