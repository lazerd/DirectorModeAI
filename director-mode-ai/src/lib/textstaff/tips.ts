/**
 * "Try this" line at the end of the morning text (Darrin 11/29/26): one thing the staff
 * can do by text that the director may not know about. Rotates daily.
 * Every tip must be something that really works from a text today. Don't add wishes.
 */
import { clubspotClubId } from '@/lib/bridge/jobs';

const ANY_CLUB = [
  'Text me a photo of a clinic sign-in sheet and I\'ll read the names back.',
  'Text MENU any time to see what needs you.',
  'Text QUIET to pause the morning text. LOUD turns it back on.',
];

/** Sleepy Hollow runs on ClubSpot through the club computer, so these work only there. */
const CLUBSPOT_CLUB = [
  // Receipts are filed by the club computer, and only Sleepy Hollow's is set up for it.
  'Text me a photo of a receipt and I\'ll fill out the reimbursement and send it in.',
  'Ask "What\'s on the courts Friday?" and I\'ll pull the ClubSpot court blocks.',
  'Text "Block courts 1-4 Saturday 9-12 for the junior social" and I\'ll set it up in ClubSpot after you say YES.',
  'Ask "Who signed up for the holiday social?" for the ClubSpot sign-up list.',
  'Text "Email everyone in the Black Friday camp that it starts at 9" and I\'ll preview it before it goes.',
  'Ask "Who still owes for the holiday social?" to see who hasn\'t been charged.',
  'Text "Charge Sarah Lee $95 for a private lesson" and I\'ll put it on her ClubSpot tab after you say YES.',
  'Ask "Any missed charges this week?" and I\'ll check your lessons and clinics against ClubSpot.',
  'Ask "What\'s on my calendar tomorrow?"',
  'Ask "Who came to Ladies B clinic Thursday?" for drop-ins and extras.',
];

export function tipOfTheDay(clubId: string, today: string): string {
  const list = clubId === clubspotClubId() ? [...CLUBSPOT_CLUB, ...ANY_CLUB] : ANY_CLUB;
  const day = Math.floor(Date.parse(`${today}T12:00:00Z`) / 86_400_000);
  return `Try this: ${list[((day % list.length) + list.length) % list.length]}`;
}
