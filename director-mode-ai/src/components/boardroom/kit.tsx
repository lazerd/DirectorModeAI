import type { ReactNode } from 'react';

/**
 * Boardroom's design kit (server-safe): ivory paper, ink navy, a brass accent, serif display type.
 *
 * One system for every screen (see scratchpad kit_notes.md):
 * - Type: page title 32, section 24, card 20, figures 28–32 (tabular), body 16, supporting 14, metadata 13. Nothing smaller.
 * - Space: content padding 16 mobile / 32 desktop, card padding 24, card gap 24, related 12, sections 32.
 * - Shape: cards 12px radius, buttons 8px radius and 44px tall.
 * - Colour: links and small text never use the bright brass (#B08D57) on paper; it fails contrast. Links are #7A5C2E,
 *   muted text #6B675F. Brass fills carry navy text, never white.
 */

/** Type scale. Use these instead of ad-hoc sizes. */
export const T = {
  page: 'font-br-serif text-[28px] sm:text-[32px] font-semibold leading-tight text-[#0B1B2B]',
  section: 'font-br-serif text-2xl font-semibold leading-snug text-[#0B1B2B]',
  card: 'font-br-serif text-xl font-semibold leading-snug text-[#0B1B2B]',
  figure: 'font-br-serif text-[28px] sm:text-[32px] font-semibold leading-none tabular-nums',
  body: 'text-base leading-relaxed',
  support: 'text-sm leading-normal',
  meta: 'text-[13px] leading-normal',
} as const;

/** Colour tokens that pass WCAG AA on both the paper (#F7F4EE) and white. */
export const C = {
  ink: '#0B1B2B', paper: '#F7F4EE', line: '#E4DDD0', hair: '#EFE9DE',
  muted: '#6B675F', // 5.1:1 on paper; replaces #7A766C / #8A857B for small text
  link: '#7A5C2E', // 5.6:1 on paper; the brass for text
  brass: '#B08D57', // fills and rules only; navy text on it (5.6:1)
  red: '#8E3A28', green: '#2F5D45', amber: '#8A5A00', blue: '#27486B', purple: '#5B3F86',
} as const;

/** A text link: navigation or supporting information. */
export const linkCls = 'font-semibold text-[#7A5C2E] underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B08D57] rounded-sm';

export type ButtonKind = 'primary' | 'secondary' | 'outline' | 'ghost' | 'link' | 'danger' | 'destructive' | 'brass' | 'gold';
const BTN_KIND: Record<ButtonKind, string> = {
  /** Navy filled: the primary action. */
  primary: 'bg-[#0B1B2B] text-white hover:bg-[#1A2F45] px-4',
  /** Outlined: a secondary action. (`secondary` and `outline` are the same.) */
  secondary: 'bg-white text-[#0B1B2B] ring-1 ring-inset ring-[#CFC6B5] hover:bg-[#FAF7F1] px-4',
  outline: 'bg-white text-[#0B1B2B] ring-1 ring-inset ring-[#CFC6B5] hover:bg-[#FAF7F1] px-4',
  /** Quiet button for Cancel and similar. */
  ghost: 'text-[#0B1B2B] hover:bg-[#F3EFE7] px-3',
  /** Text link that still has a 44px touch target. */
  link: 'text-[#7A5C2E] underline-offset-2 hover:underline px-1',
  /** Red outlined: destructive. (`danger` and `destructive` are the same.) */
  danger: 'bg-white text-[#8E3A28] ring-1 ring-inset ring-[#D9A79A] hover:bg-[#FBF1EE] px-4',
  destructive: 'bg-white text-[#8E3A28] ring-1 ring-inset ring-[#D9A79A] hover:bg-[#FBF1EE] px-4',
  /** Gold filled: the featured action on navy. Navy text (white on brass fails contrast). */
  brass: 'bg-[#B08D57] text-[#0B1B2B] hover:bg-[#C4A26A] px-4',
  gold: 'bg-[#B08D57] text-[#0B1B2B] hover:bg-[#C4A26A] px-4',
};
/** Button classes, for a <Link> or <a> that should look like a button. */
export const btnCls = (kind: ButtonKind = 'primary', extra = '') =>
  `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B08D57] ${BTN_KIND[kind] ?? BTN_KIND.primary} ${extra}`;

export function Card({ children, className = '', title, action, id, padded = true }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; id?: string; padded?: boolean }) {
  return (
    <section id={id} className={`rounded-xl border border-[#E4DDD0] bg-white shadow-[0_1px_0_rgba(11,27,43,0.04)] ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#EFE9DE] px-4 py-4 sm:px-6">
          <h2 className={T.card}>{title}</h2>
          {action}
        </div>
      )}
      <div className={padded ? 'p-4 sm:p-6' : ''}>{children}</div>
    </section>
  );
}

const TONES: Record<string, string> = {
  ink: 'bg-[#0B1B2B] text-white', brass: 'bg-[#F3EAD9] text-[#6B4F22] ring-1 ring-[#E3D2B0]', green: 'bg-[#E7F0EA] text-[#2F5D45] ring-1 ring-[#CFE0D5]',
  red: 'bg-[#F8E6E1] text-[#8E3A28] ring-1 ring-[#EFCFC6]', gray: 'bg-[#F1EEE8] text-[#55534E] ring-1 ring-[#E4DFD5]', blue: 'bg-[#E6EEF6] text-[#27486B] ring-1 ring-[#CFDDEB]', amber: 'bg-[#FBF0D9] text-[#7A4F00] ring-1 ring-[#F1DDB0]',
  purple: 'bg-[#EFE9F7] text-[#5B3F86] ring-1 ring-[#DCD0EE]',
};
export type Tone = 'ink' | 'brass' | 'green' | 'red' | 'gray' | 'blue' | 'amber' | 'purple';

/** Each tone carries its own mark, so colour is never the only signal. */
const ICON: Record<string, ReactNode> = {
  green: <path d="M3.5 8.5l3 3 6-7" />,
  red: <><path d="M8 4v5" /><path d="M8 11.8v.2" /></>,
  amber: <><path d="M8 2.5l6 11H2z" /><path d="M8 7v3" /></>,
  blue: <><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></>,
  gray: <circle cx="8" cy="8" r="2.5" />,
  purple: <><rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M5.5 7V5.5a2.5 2.5 0 015 0V7" /></>,
  brass: <circle cx="8" cy="8" r="2.5" />,
  ink: <circle cx="8" cy="8" r="2.5" />,
};

/**
 * The one status vocabulary. Every status badge in Boardroom reads from here:
 * Draft gray · Open / Awaiting meeting blue · Needs review / Missing requirement amber ·
 * Overdue / Not ready red · Ready / Approved green · Defeated neutral gray · Restricted purple.
 */
export const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'gray' },
  open: { label: 'Open', tone: 'blue' },
  awaiting_meeting: { label: 'Awaiting meeting', tone: 'blue' },
  scheduled: { label: 'Awaiting meeting', tone: 'blue' },
  in_meeting: { label: 'In the meeting', tone: 'blue' },
  awaiting_consent: { label: 'Awaiting consents', tone: 'blue' },
  needs_review: { label: 'Needs review', tone: 'amber' },
  review_required: { label: 'Needs review', tone: 'amber' },
  pending_review: { label: 'Needs review', tone: 'amber' },
  management_review: { label: 'Needs review', tone: 'amber' },
  discrepancy: { label: 'Needs review', tone: 'amber' },
  missing_requirement: { label: 'Missing requirement', tone: 'amber' },
  additional_requirements: { label: 'Missing requirement', tone: 'amber' },
  required: { label: 'Required', tone: 'amber' },
  pending: { label: 'Pending', tone: 'amber' },
  overdue: { label: 'Overdue', tone: 'red' },
  not_ready: { label: 'Not ready', tone: 'red' },
  not_confirmed: { label: 'Not ready', tone: 'red' },
  blocked: { label: 'Blocked', tone: 'red' },
  conflicting_rules: { label: 'Provisions disagree', tone: 'red' },
  no_quorum: { label: 'No quorum', tone: 'red' },
  disputed: { label: 'Disputed', tone: 'red' },
  ready: { label: 'Ready', tone: 'green' },
  approved: { label: 'Approved', tone: 'green' },
  adopted: { label: 'Adopted', tone: 'green' },
  carried: { label: 'Carried', tone: 'green' },
  completed: { label: 'Completed', tone: 'green' },
  verified: { label: 'Verified', tone: 'green' },
  eligible: { label: 'Authority confirmed', tone: 'green' },
  defeated: { label: 'Defeated', tone: 'gray' },
  failed: { label: 'Defeated', tone: 'gray' },
  rescinded: { label: 'Rescinded', tone: 'gray' },
  withdrawn: { label: 'Withdrawn', tone: 'gray' },
  superseded: { label: 'Superseded', tone: 'gray' },
  expired: { label: 'Expired', tone: 'gray' },
  closed: { label: 'Closed', tone: 'gray' },
  amended: { label: 'Amended', tone: 'brass' },
  restricted: { label: 'Restricted', tone: 'purple' },
  executive: { label: 'Executive session', tone: 'purple' },
};

/** Sentence case: "no quorum" → "No quorum". */
export const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * A status badge: always text plus a mark, sentence case, 13px.
 * `<Badge status="open" />` reads the shared vocabulary; `<Badge tone="red">Custom</Badge>` still works.
 */
export function Badge({ children, tone, status, icon = true, className = '' }: { children?: ReactNode; tone?: Tone | string; status?: string; icon?: boolean; className?: string }) {
  const st = status ? STATUS[status] : undefined;
  const t = (tone ?? st?.tone ?? 'gray') as string;
  const text = children ?? st?.label ?? (status ? sentence(label(status)) : '');
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5 ${TONES[t] ?? TONES.gray} ${className}`}>
      {icon && <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">{ICON[t] ?? ICON.gray}</svg>}
      {typeof text === 'string' ? sentence(text) : text}
    </span>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-[#55534E]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-[#6B675F]">{hint}</span>}
    </label>
  );
}
/** 16px text (no zoom on iPhone) and a 44px touch target. */
export const inputCls = 'min-h-[44px] w-full rounded-lg border border-[#CFC6B5] bg-white px-3 py-2 text-base text-[#0B1B2B] outline-none focus:border-[#B08D57] focus:ring-2 focus:ring-[#B08D57]/25';

export function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return <p role="alert" className="mt-3 rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">{error}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-[#DCD4C5] bg-[#FBF9F5] px-4 py-6 text-center text-sm text-[#6B675F]">{children}</p>;
}

/**
 * A row of key facts under a page title, with hairline dividers: "Amount · Decision date · Who decides · Readiness".
 * Two columns on phones, one row from tablet up.
 */
export function SummaryStrip({ items, className = '' }: { items: { label: string; value: ReactNode; note?: ReactNode; href?: string }[]; className?: string }) {
  const n = items.length;
  return (
    <dl className={`grid grid-cols-2 overflow-hidden rounded-xl border border-[#E4DDD0] bg-white ${n >= 4 ? 'md:grid-cols-4' : n === 3 ? 'md:grid-cols-3' : ''} ${className}`}>
      {items.map((it, i) => (
        <div key={i} className={`min-w-0 border-[#EFE9DE] px-4 py-4 sm:px-6 ${i % 2 ? 'border-l' : ''} ${i >= 2 ? 'border-t md:border-t-0' : ''} ${i > 0 ? 'md:border-l' : ''}`}>
          <dt className="text-[13px] text-[#6B675F]">{it.label}</dt>
          <dd className="mt-1 text-lg font-semibold leading-snug tabular-nums text-[#0B1B2B]">{it.href ? <a href={it.href} className="hover:underline">{it.value}</a> : it.value}</dd>
          {it.note && <dd className="mt-0.5 text-[13px] text-[#6B675F]">{it.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** A labelled two-column table of facts ("Decision maker | Board of Directors"). */
export function FactTable({ rows, className = '' }: { rows: { label: ReactNode; value: ReactNode; tone?: 'red' }[]; className?: string }) {
  return (
    <table className={`w-full text-left text-[15px] ${className}`}>
      <tbody className="divide-y divide-[#EFE9DE]">
        {rows.map((r, i) => (
          <tr key={i}>
            <th scope="row" className="w-[45%] py-2.5 pr-3 align-top text-sm font-normal text-[#6B675F]">{r.label}</th>
            <td className={`py-2.5 align-top font-semibold tabular-nums ${r.tone === 'red' ? 'text-[#8E3A28]' : 'text-[#0B1B2B]'}`}>{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A primary financial figure: 28–32px serif, tabular numerals. */
export function Figure({ label: l, value, note, tone }: { label: ReactNode; value: ReactNode; note?: ReactNode; tone?: 'red' | 'green' | 'amber' }) {
  const c = tone === 'red' ? 'text-[#8E3A28]' : tone === 'green' ? 'text-[#2F5D45]' : tone === 'amber' ? 'text-[#7A4F00]' : 'text-[#0B1B2B]';
  return (
    <div className="min-w-0">
      <p className="text-sm text-[#6B675F]">{l}</p>
      <p className={`mt-1 ${T.figure} ${c}`}>{value}</p>
      {note && <p className="mt-1 text-[13px] text-[#6B675F]">{note}</p>}
    </div>
  );
}

/** Native disclosure with a 44px summary row. Server-safe (no state). */
export function Disclosure({ summary, children, className = '', open }: { summary: ReactNode; children: ReactNode; className?: string; open?: boolean }) {
  return (
    <details className={`group ${className}`} open={open}>
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 text-sm font-semibold text-[#7A5C2E] hover:underline [&::-webkit-details-marker]:hidden">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0 transition-transform group-open:rotate-90"><path d="M6 3.5L10.5 8 6 12.5" /></svg>
        {summary}
      </summary>
      <div className="pb-1 pt-1">{children}</div>
    </details>
  );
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

/** Tone per status, kept for screens that pass `tone={STATUS_TONE[x]}`. Mirrors STATUS above. */
export const STATUS_TONE: Record<string, string> = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.tone]));
/** "no_quorum" → "no quorum". Use `sentence(label(x))` (or `<Badge status>`) where it starts a line. */
export const label = (s: string) => s.replace(/_/g, ' ');

export function PageHead({ eyebrow, title, children, description }: { eyebrow?: string; title: string; children?: ReactNode; description?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-sm font-semibold text-[#7A5C2E]">{eyebrow}</p>}
        <h1 className={T.page}>{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-base text-[#55534E]">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
