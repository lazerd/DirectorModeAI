/**
 * MixerMode "Email players" (Darrin 12/10/26): the event reminder a director sends
 * from ClubMode, with each player's game-day link (court assignments + standings).
 * Pure builders here; the route does auth, billing and sending.
 */
import { esc } from '@/lib/escapeHtml';

export interface ReminderEvent {
  name: string;
  event_date: string; // yyyy-mm-dd
  start_time: string | null; // HH:MM:SS
  event_code: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "Friday, December 11 at 10:00 AM", no timezone math: the date and time are what the director typed. */
export function whenLine(e: Pick<ReminderEvent, 'event_date' | 'start_time'>): string {
  const [y, m, d] = e.event_date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  if (!e.start_time) return day;
  const [hh, mm] = e.start_time.split(':').map(Number);
  const h12 = ((hh + 11) % 12) + 1;
  return `${day} at ${h12}:${pad(mm || 0)} ${hh < 12 ? 'AM' : 'PM'}`;
}

export function gameDayUrl(appUrl: string, code: string) {
  return `${appUrl}/event/${encodeURIComponent(code)}`;
}

export function defaultSubject(e: ReminderEvent) {
  return `${e.name}: your game-day link`;
}

/** The director's note: plain text, blank line = new paragraph, "- " lines kept as typed. */
function noteHtml(note: string) {
  return note
    .trim()
    .split(/\n\s*\n/)
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.5">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function reminderHtml(o: { event: ReminderEvent; url: string; note: string; firstName?: string | null; clubName?: string | null }) {
  const hi = o.firstName ? `Hi ${esc(o.firstName)},` : 'Hi there,';
  return `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;max-width:560px;margin:0 auto;color:#111;font-size:15px">
  <p style="margin:0 0 14px">${hi}</p>
  <h2 style="margin:0 0 4px;font-size:22px">${esc(o.event.name)}</h2>
  <p style="margin:0 0 18px;color:#444">${esc(whenLine(o.event))}${o.clubName ? ` · ${esc(o.clubName)}` : ''}</p>
  ${o.note.trim() ? noteHtml(o.note) : ''}
  <div style="margin:22px 0;padding:18px;border-radius:12px;background:#f4f7ec;border:1px solid #dfe8c8">
    <p style="margin:0 0 10px;font-weight:700">Your game-day page</p>
    <p style="margin:0 0 14px;line-height:1.5">Open it on your phone at the courts to see your court and partners for each round, plus live standings.</p>
    <a href="${esc(o.url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700">Open game day</a>
    <p style="margin:12px 0 0;font-size:13px;color:#666">${esc(o.url)}</p>
  </div>
</div>`;
}
