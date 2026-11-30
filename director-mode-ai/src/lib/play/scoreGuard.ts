import type { GuestMixer } from '@/lib/mixer/guestMixer';

/**
 * Who may enter a court's score. Returns the reason they can't, or null when they can.
 *
 * The host can fix anything, any time. A player scores the round being played, while the night is
 * live. On top of that (11/21 audit): they have to be in tonight's rotation (someone who left or was
 * removed keeps their link, but not the pen), and once a court has a score only the four on that
 * court, or the host, can change it. Anyone playing can still enter a missing score for a court
 * whose players forgot.
 */
export function scoreBlock(
  m: GuestMixer,
  who: { isHost: boolean; playerId: string | null; live: boolean },
  round: number,
  court: number,
): string | null {
  const r = m.rounds.find((x) => x.number === round);
  const x = r?.matches.find((y) => y.court === court);
  if (!r || !x) return 'That court isn’t in this round.';
  if (who.isHost) return null;
  const locked = 'Scores for that round are locked. Ask the host to fix it.';
  if (!who.live || round !== m.rounds[m.rounds.length - 1]?.number) return locked;
  const id = who.playerId;
  if (!id || !m.players.some((p) => p.id === id && !p.out)) return 'Only people playing tonight can enter scores. Ask the host.';
  const onCourt = x.teamA.includes(id) || x.teamB.includes(id);
  if (!onCourt && (x.scoreA != null || x.scoreB != null)) return 'That court already has a score. Its players or the host can change it.';
  return null;
}
