/** "Right now" in the club's own time zone, with today's and tomorrow's dates written out. */
export function nowLine(timeZone: string, now: Date = new Date()): string {
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
  const long = (d: Date) => d.toLocaleDateString('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');
  // Step a calendar day at a time from the club's own noon, so a DST change can't skip or repeat a date.
  const noon = new Date(`${ymd(now)}T12:00:00Z`);
  const plus = (n: number) => new Date(noon.getTime() + n * 86_400_000);
  const day = (d: Date) => `${d.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} (${d.toISOString().slice(0, 10)})`;
  return `Right now at the club it is ${time} on ${long(now)}. TODAY is ${day(plus(0))}. Tomorrow is ${day(plus(1))}. Yesterday was ${day(plus(-1))}. Resolve "today", "tonight", "this morning", "this week", "Saturday" from these dates and never from any other clock.`;
}
