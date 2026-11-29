# Moving the text staff to another club

Darrin, 11/29/26: "make sure we can transfer every single skill we've established over to a different club."

The texting staff Darrin uses today has 13 skills. This lists where each one runs now and what it takes to move it to another club.

## The 13 skills

| # | Text | Runs on | Sleepy Hollow-only part | To move it |
|---|------|---------|-------------------------|------------|
| 1 | "What's on the courts Tuesday?" | SH computer → ClubSpot | Code lives only in court-booker/clubmode-bridge.js | ClubSpot club: put it in the Connector. TopDog club: write the TopDog version |
| 2 | "Block 3 and 4 at 10" / "book me a court" | SH computer → ClubSpot | Same; Court 11 rule | Same as #1. The court rule becomes a house rule |
| 3 | "Who signed up for the camp?" | SH computer → ClubSpot | Same | Same as #1 |
| 4 | "Email everyone in this morning's camp" | ClubMode sends, list from #3 | Nothing beyond #3 | Comes with #3 |
| 5 | "Who's been charged for the social?" | SH computer → ClubSpot | Same | Same as #1 |
| 6 | "Charge anyone who hasn't paid" | SH computer → ClubSpot tab | Same | ClubSpot: Connector. Clubessential: import file (`clubessential_import`) |
| 7 | "Charge Max $90 for today's lesson" | SH computer → ClubSpot tab | Pro lesson product IDs in code (clubspot.ts and bridge `LESSON_PRODUCTS`); Cohen never-bill rule in code | Products go in club settings; never-bill becomes a house rule; then the same as #6 |
| 8 | "Charge my lessons from today" | ClubMode reads the pro's Google Calendar, then #7 | Nothing (each pro connects their calendar) | Comes with #7 |
| 9 | "Ladies C attendance is in, bill the drop-ins" | SH computer: team-practice-audit.py | SH attendance Google Sheet, its tabs and rosters; clinic product IDs in code | Use ClubMode attendance (the sign-in photo, #12) instead of the sheet. Clinic products go in club settings |
| 10 | "What did I miss charging?" (7am daily) | SH computer: missed-charges.js | Built on Ledger, the SH roster file, #9 and ClubSpot | Rebuild once #7 and #9 are moved (same checks, run per club) |
| 11 | Receipt photo → reimbursement | ClubMode reads it, SH computer fills the form | Darrin's form, Edi's email, Gmail login | Per club: form + who it goes to, stored in club settings. Mail goes from ClubMode |
| 12 | Sign-in sheet photo → attendance | ClubMode | None | Works now |
| 13 | "Remember: Red Ball is Alex's class" (house rules) | ClubMode | None | Works now |

Also already per club, with nothing to move: the morning huddle and evening recap, clinic reminders and "spots left" notes (for classes kept in ClubMode), approving board tasks by YES, and every ClubMode page skill (programs, events, leagues, CaptainMode, email, people).

## What blocks moving them

1. **The ClubSpot skills (1–7) only turn on for Sleepy Hollow.**
   - `clubspot.ts` resolve: `ctx.clubId === clubspotClubId()`. `tips.ts` and `bridge/auth.ts` check the same id.
   - Fix: a per-club setting naming the club's software (courts, billing, sign-ups), and each skill picks its tool from that setting.
2. **The work code lives on Darrin's PC.** It is in court-booker (clubmode-bridge.js, missed-charges.js, ledger-*, audits/*.py), not in the Connector.
   - Fix: move each handler into connector.js as an adapter (clubspot / topdog / clubessential).
3. **Sleepy Hollow facts are written into the code.** These are pro lesson products, clinic products, the clinic tab map, the Cohen never-bill rule, the Court 11 rule, "Pacific" and "Sleepy Hollow" in prompts.
   - Fix: club settings + house rules.
4. **Billing #9–10 needs SH's Google Sheet.**
   - Fix: drive it from ClubMode attendance.

## The test before a club goes live

Run the same 13 texts through the Connector paired to the QA Test Club (`scripts/_connector-e2e.ts`), then at the real club. A skill counts as moved only when its text works there the way it does for Darrin.
