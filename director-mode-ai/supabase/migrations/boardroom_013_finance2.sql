-- Boardroom 013: mapping safety and exact filing links (additive only).
--  * A brief that goes back to draft because an account mapping changed after approval keeps
--    why, when, by whom and which accounts moved, so the treasurer re-approves knowingly.
--  * Each Form 990 row keeps the link to that exact return (ProPublica's PDF of the filing),
--    so a peer comparison can open the return it actually used.

alter table br_briefs add column if not exists reopened jsonb;

alter table br_benchmarks add column if not exists filing_url text;
