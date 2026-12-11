/** Strategic-plan objectives: shared by the page, its client editor and the AI connector. */
export const AREAS = ['Membership', 'Finance', 'Facilities', 'Golf', 'Racquets', 'Food & Beverage', 'Staff', 'Governance', 'Other'];
export const STATUS: Record<string, { label: string; dot: string }> = {
  on_track: { label: 'On track', dot: 'bg-[#3E7C4F]' },
  at_risk: { label: 'At risk', dot: 'bg-[#C9962B]' },
  off_track: { label: 'Off track', dot: 'bg-[#A24936]' },
  done: { label: 'Done', dot: 'bg-[#0B1B2B]' },
};
