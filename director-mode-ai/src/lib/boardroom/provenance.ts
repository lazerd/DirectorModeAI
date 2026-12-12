/**
 * Where a decision in the log comes from. A decision decided in Boardroom links its motion; one taken
 * from minutes links them (and usually the sentence it came from). A decision typed in from memory or an
 * old binder has neither: it may be perfectly valid, but nothing in the record shows it, so every screen
 * that shows or cites it (Decisions, Ask, the board packet, the connector, the export) says so in the same
 * words. Missing paperwork does not make a decision invalid; it is a different kind of entry. Pure.
 */

export const HISTORICAL_LABEL = 'Historical entry — original record not attached';

export type ProvenanceKind = 'motion' | 'minutes' | 'source_excerpt' | 'historical_unattached';
export type Provenance = {
  kind: ProvenanceKind;
  /** True when no motion, minutes or source excerpt is attached. */
  historical: boolean;
  /** Plain words for screens and the export. */
  label: string;
};

type DecisionSourceFields = { motion_id?: string | null; minutes_id?: string | null; source_excerpt?: string | null; [k: string]: unknown };

export function decisionProvenance(d: DecisionSourceFields): Provenance {
  if (d.motion_id) return { kind: 'motion', historical: false, label: 'Decided on a motion recorded in Boardroom' };
  if (d.minutes_id) return { kind: 'minutes', historical: false, label: 'Recorded in approved minutes' };
  if (d.source_excerpt && d.source_excerpt.trim()) return { kind: 'source_excerpt', historical: false, label: 'Source excerpt attached' };
  return { kind: 'historical_unattached', historical: true, label: HISTORICAL_LABEL };
}

/** The label to put next to a decision wherever it is cited, or null when its source is attached. */
export const historicalNote = (d: DecisionSourceFields): string | null => (decisionProvenance(d).historical ? HISTORICAL_LABEL : null);
