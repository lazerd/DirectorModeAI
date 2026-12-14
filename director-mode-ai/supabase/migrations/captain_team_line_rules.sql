-- Per-line rating rules from the league, e.g. [{"court":3,"max_rating":2.5}]
-- (NorCal 40+ Daytime 2.5+: doubles line 2 must be 2.5s). Hard rules: the
-- generator follows them and a lineup that breaks one cannot be saved.
alter table captain_teams add column if not exists line_rules jsonb;
