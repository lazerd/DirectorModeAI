import type { ReactNode } from 'react';

/** Boardroom's design kit (server-safe): ivory paper, ink navy, a brass accent, serif display type. */

export function Card({ children, className = '', title, action, id }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <section id={id} className={`rounded-xl border border-[#E4DDD0] bg-white shadow-[0_1px_0_rgba(11,27,43,0.04)] ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-[#EFE9DE] px-5 py-3.5">
          <h2 className="font-br-serif text-[17px] font-semibold text-[#0B1B2B]">{title}</h2>
          {action}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

const TONES: Record<string, string> = {
  ink: 'bg-[#0B1B2B] text-white', brass: 'bg-[#F3EAD9] text-[#7A5C2E] ring-1 ring-[#E3D2B0]', green: 'bg-[#E7F0EA] text-[#2F5D45] ring-1 ring-[#CFE0D5]',
  red: 'bg-[#F8E6E1] text-[#8E3A28] ring-1 ring-[#EFCFC6]', gray: 'bg-[#F1EEE8] text-[#5C5A55] ring-1 ring-[#E4DFD5]', blue: 'bg-[#E6EEF6] text-[#27486B] ring-1 ring-[#CFDDEB]', amber: 'bg-[#FBF0D9] text-[#8A5A00] ring-1 ring-[#F1DDB0]',
};
export function Badge({ children, tone = 'gray' }: { children: ReactNode; tone?: keyof typeof TONES | string }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONES[tone] ?? TONES.gray}`}>{children}</span>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-[#6B675F]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[#8A857B]">{hint}</span>}
    </label>
  );
}
export const inputCls = 'w-full rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:border-[#B08D57] focus:ring-2 focus:ring-[#B08D57]/20';

export function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="mt-2 rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">{error}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-[#DCD4C5] bg-[#FBF9F5] px-4 py-6 text-center text-sm text-[#7A766C]">{children}</p>;
}

export const usd = (cents: number | null | undefined, opts: { compact?: boolean } = {}) => {
  if (cents == null) return '—';
  const v = cents / 100;
  if (opts.compact && Math.abs(v) >= 1_000_000) return `${v < 0 ? '−' : ''}$${(Math.abs(v) / 1_000_000).toFixed(2)}M`;
  if (opts.compact && Math.abs(v) >= 10_000) return `${v < 0 ? '−' : ''}$${Math.round(Math.abs(v) / 1000)}k`;
  return `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0, minimumFractionDigits: Math.abs(v) < 100 && v % 1 ? 2 : 0 })}`;
};
// Club time zone. Servers run in UTC, so every time shown must name the zone (a 7 PM meeting read as 3 AM).
export const CLUB_TZ = 'America/Los_Angeles';
export const fmtDate = (s: string | null | undefined, style: 'medium' | 'long' = 'medium') => (s ? new Date(s.length === 10 ? s + 'T12:00:00Z' : s).toLocaleDateString('en-US', { dateStyle: style, timeZone: s.length === 10 ? 'UTC' : CLUB_TZ }) : '—');
export const fmtDateTime = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: CLUB_TZ }) : '—');

/** "December 15" in club time: the day a meeting decides something. */
export const meetingDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: CLUB_TZ });
/** For an undecided motion on a meeting: "For decision December 15" (never "decided", which reads as done). */
export const forDecision = (meetingStartsAt: string) => `For decision ${meetingDay(meetingStartsAt)}`;
/** "6 of 9 consented · 3 remaining": written consent is unanimous, so say how many are still needed. */
export const consentCount = (consented: number, total: number) => `${consented} of ${total} consented · ${Math.max(0, total - consented)} remaining`;

/** When an open vote gets settled: its close time, or the meeting it waits for. */
export const whenDecided = (closesAt: string | null | undefined, meetingStartsAt?: string | null) =>
  closesAt ? `closes ${fmtDateTime(closesAt)}` : meetingStartsAt ? forDecision(meetingStartsAt).replace(/^For/, 'for') : 'open until the chair closes it';

/** Meeting date pieces in club time, for the docket. */
export function meetingParts(iso: string) {
  const d = new Date(iso);
  const p = (o: Intl.DateTimeFormatOptions) => d.toLocaleString('en-US', { ...o, timeZone: CLUB_TZ });
  const dayKey = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: CLUB_TZ });
  const days = Math.round((Date.parse(dayKey(d)) - Date.parse(dayKey(new Date()))) / 86_400_000);
  return { day: p({ day: 'numeric' }), weekday: p({ weekday: 'long' }), month: p({ month: 'long' }), time: p({ hour: 'numeric', minute: '2-digit' }), days, rel: days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days` };
}

/**
 * One pip per voting seat, brass once that director has responded. Boardroom's signature mark.
 * `advance`: a meeting motion not yet recorded, where responses are non-binding advance indications, not votes.
 */
export function SeatPips({ voted, total, advance = false, consent = false, dark = false, className = '' }: { voted: number; total: number; advance?: boolean; consent?: boolean; dark?: boolean; className?: string }) {
  const said = advance ? `${voted} of ${total} directors have given an advance indication (not a vote)` : consent ? `${consentCount(voted, total)}` : `${voted} of ${total} directors have voted`;
  return (
    <span role="img" aria-label={said} className={`flex gap-1 ${className}`}>
      {Array.from({ length: total }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < voted ? 'bg-[#B08D57]' : dark ? 'bg-white/15' : 'bg-[#E9E2D4]'}`} />)}
    </span>
  );
}

export const STATUS_TONE: Record<string, string> = {
  adopted: 'green', carried: 'green', approved: 'green', completed: 'green', eligible: 'green',
  defeated: 'red', failed: 'red', rescinded: 'red', disputed: 'red', no_quorum: 'red', conflicting_rules: 'red', overdue: 'red',
  open: 'blue', pending: 'amber', pending_review: 'amber', draft: 'gray', management_review: 'amber', review_required: 'amber', additional_requirements: 'amber', blocked: 'amber',
  superseded: 'gray', expired: 'gray', withdrawn: 'gray', amended: 'brass',
};
export const label = (s: string) => s.replace(/_/g, ' ');

export function PageHead({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="text-xs font-semibold text-[#B08D57]">{eyebrow}</p>}
        <h1 className="font-br-serif text-3xl font-semibold text-[#0B1B2B]">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
