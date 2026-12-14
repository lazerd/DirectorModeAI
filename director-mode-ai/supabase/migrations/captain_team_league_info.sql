-- The league's own rules and deadlines for this team (playoff format, notify-by
-- dates, roster rules), in the captain's words. Shown on the Schedule tab.
alter table captain_teams add column if not exists league_info text;
