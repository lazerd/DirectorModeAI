-- CourtConnect: who can find a game, a level range that means something, and
-- a guest fee for non-members on public games (2026-12-18, Darrin).
--
--   1. pf_games.visibility
--        'private' -- only the people the host invites (the level-matched
--                     email, their own friends). Not on the club board.
--        'club'    -- every member sees it on the club board. This is what
--                     every game did before today, so existing games get it.
--        'public'  -- also on the club's public "Club Games" page, where a
--                     non-member can claim a spot.
--
--   2. Requests. Someone outside the level range no longer just bounces off:
--      they ask, and the host lets them in or says not this time. A request is
--      a pf_game_players row with status 'asked' (a member by person_id, an
--      outsider as a guest seat), and the host's answer turns it into 'in' or
--      'refused'. The level is what the player told us (self_level) -- nobody
--      is looked up anywhere.
--
--   3. The guest fee. Set once per club (club_payments.game_guest_fee_cents,
--      null/0 = off). A NON-MEMBER who takes a spot on a PUBLIC game owes it;
--      members never do. Their seat is held (status 'in', payment_status
--      'pending', pay_hold_until) while they pay on the club's own connected
--      Square (/pay/game/<seat id>, lib/squareConnect.ts). A hold that runs out
--      unpaid gives the spot back (pf_release_unpaid). A payment that lands
--      after that re-seats them if there is still room (pf_seat_paid).
--
-- Safe to re-run.

-- ----------------------------------------------------------------- columns

ALTER TABLE pf_games ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'club';
ALTER TABLE pf_games DROP CONSTRAINT IF EXISTS pf_games_visibility_check;
ALTER TABLE pf_games ADD CONSTRAINT pf_games_visibility_check
  CHECK (visibility IN ('private', 'club', 'public'));
CREATE INDEX IF NOT EXISTS idx_pf_games_public_open
  ON pf_games (club_id, starts_at) WHERE visibility = 'public' AND status = 'open';

ALTER TABLE club_payments ADD COLUMN IF NOT EXISTS game_guest_fee_cents integer;
ALTER TABLE club_payments DROP CONSTRAINT IF EXISTS club_payments_game_guest_fee_chk;
ALTER TABLE club_payments ADD CONSTRAINT club_payments_game_guest_fee_chk
  CHECK (game_guest_fee_cents IS NULL OR game_guest_fee_cents BETWEEN 0 AND 50000);
COMMENT ON COLUMN club_payments.game_guest_fee_cents IS
  'CourtConnect: what a non-member pays to take a spot on a public game. Null or 0 = no fee.';

ALTER TABLE pf_game_players ADD COLUMN IF NOT EXISTS self_level numeric(2,1);
ALTER TABLE pf_game_players ADD COLUMN IF NOT EXISTS payment_status text;
ALTER TABLE pf_game_players ADD COLUMN IF NOT EXISTS amount_cents integer;
ALTER TABLE pf_game_players ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE pf_game_players ADD COLUMN IF NOT EXISTS pay_hold_until timestamptz;
ALTER TABLE pf_game_players ADD COLUMN IF NOT EXISTS square_order_id text;
ALTER TABLE pf_game_players DROP CONSTRAINT IF EXISTS pf_game_players_payment_status_check;
ALTER TABLE pf_game_players ADD CONSTRAINT pf_game_players_payment_status_check
  CHECK (payment_status IS NULL OR payment_status IN ('pending', 'paid'));
ALTER TABLE pf_game_players DROP CONSTRAINT IF EXISTS pf_game_players_self_level_check;
ALTER TABLE pf_game_players ADD CONSTRAINT pf_game_players_self_level_check
  CHECK (self_level IS NULL OR self_level BETWEEN 1.0 AND 7.0);
CREATE INDEX IF NOT EXISTS idx_pf_game_players_pay_hold
  ON pf_game_players (pay_hold_until) WHERE payment_status = 'pending';

COMMENT ON COLUMN pf_game_players.self_level IS
  'The level the player gave when asking to join (self-reported, never looked up).';
COMMENT ON COLUMN pf_game_players.payment_status IS
  'Guest fee on a public game: pending while the seat is held, paid once Square confirms. Null = nothing owed.';

ALTER TABLE pf_game_players DROP CONSTRAINT IF EXISTS pf_game_players_status_check;
ALTER TABLE pf_game_players ADD CONSTRAINT pf_game_players_status_check
  CHECK (status IN ('in', 'out', 'wait', 'no', 'asked', 'refused'));

ALTER TABLE pf_guest_links DROP CONSTRAINT IF EXISTS pf_guest_links_status_check;
ALTER TABLE pf_guest_links ADD CONSTRAINT pf_guest_links_status_check
  CHECK (status IN ('invited', 'in', 'no', 'left', 'removed', 'asked', 'refused'));

-- ----------------------------------------------------------------- helpers

-- What a non-member owes for a spot on this game. 0 unless the game is public
-- and the club has a fee set.
CREATE OR REPLACE FUNCTION public.pf_guest_fee(p_game uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE WHEN g.visibility = 'public' THEN greatest(coalesce(cp.game_guest_fee_cents, 0), 0) ELSE 0 END
    FROM pf_games g
    LEFT JOIN club_payments cp ON cp.club_id = g.club_id
   WHERE g.id = p_game;
$$;

-- Can the club take a card through its own Square right now?
CREATE OR REPLACE FUNCTION public.pf_card_ready(p_club uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM club_payments cp
     WHERE cp.club_id = p_club AND cp.provider = 'square' AND cp.provider_status = 'connected'
  );
$$;

/*
 * Give back every held seat whose time to pay has run out. Called before
 * anything counts seats (claims, the board, the public page), because there is
 * no minute-by-minute cron. The friend's link goes back to 'invited' so they
 * can try again; a full game reopens.
 */
CREATE OR REPLACE FUNCTION public.pf_release_unpaid(p_game uuid DEFAULT NULL, p_club uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  n integer := 0;
  r record;
BEGIN
  FOR r IN
    SELECT gp.id, gp.game_id
      FROM pf_game_players gp
      JOIN pf_games g ON g.id = gp.game_id
     WHERE gp.status = 'in' AND gp.payment_status = 'pending' AND gp.pay_hold_until < now()
       AND (p_game IS NULL OR gp.game_id = p_game)
       AND (p_club IS NULL OR g.club_id = p_club)
  LOOP
    -- Game first, then seat: the same lock order as every claim.
    PERFORM 1 FROM pf_games WHERE id = r.game_id FOR UPDATE;
    UPDATE pf_game_players SET status = 'out', left_at = now()
     WHERE id = r.id AND status = 'in' AND payment_status = 'pending' AND pay_hold_until < now();
    IF FOUND THEN
      n := n + 1;
      UPDATE pf_guest_links SET status = 'invited' WHERE seat_id = r.id AND status = 'in';
      UPDATE pf_games SET status = 'open', filled_at = NULL, reminder_sent_at = NULL, updated_at = now()
       WHERE id = r.game_id AND status = 'full';
    END IF;
  END LOOP;
  RETURN n;
END;
$$;

-- --------------------------------------------------- an outside friend taps in

/*
 * Replaces pf_guest_claim (pf_guest_invites.sql). Same lock and capacity rule,
 * plus: on a public game with a guest fee, the seat is HELD for 30 minutes
 * while they pay, and a friend who has asked (out of range) or been turned
 * down cannot tap their way past the host. A seat they had before (a hold
 * that ran out, a payment that already landed) is reused, so nobody pays twice.
 */
CREATE OR REPLACE FUNCTION public.pf_guest_claim(p_token text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  l pf_guest_links%ROWTYPE;
  g pf_games%ROWTYPE;
  c pf_guest_contacts%ROWTYPE;
  prior pf_game_players%ROWTYPE;
  taken integer;
  seat uuid;
  fee integer;
  owes boolean;
BEGIN
  SELECT * INTO l FROM pf_guest_links WHERE token = p_token;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  SELECT * INTO g FROM pf_games WHERE id = l.game_id FOR UPDATE;
  IF g.status = 'cancelled' THEN RETURN jsonb_build_object('result', 'cancelled'); END IF;
  IF g.status = 'expired' OR g.starts_at <= now() THEN RETURN jsonb_build_object('result', 'past'); END IF;
  PERFORM pf_release_unpaid(g.id);
  SELECT * INTO g FROM pf_games WHERE id = l.game_id;

  -- Re-read under the game lock so a double tap cannot seat twice.
  SELECT * INTO l FROM pf_guest_links WHERE token = p_token FOR UPDATE;
  IF l.seat_id IS NOT NULL THEN
    SELECT * INTO prior FROM pf_game_players WHERE id = l.seat_id;
  END IF;
  IF l.status = 'in' THEN
    RETURN jsonb_build_object(
      'result', 'already_in',
      'seat_id', l.seat_id,
      'pay_cents', CASE WHEN prior.payment_status = 'pending' THEN coalesce(prior.amount_cents, 0) ELSE 0 END
    );
  END IF;
  IF l.status = 'removed' THEN RETURN jsonb_build_object('result', 'removed'); END IF;
  IF l.status = 'asked' THEN RETURN jsonb_build_object('result', 'already_asked'); END IF;
  IF l.status = 'refused' THEN RETURN jsonb_build_object('result', 'refused'); END IF;

  SELECT count(*) INTO taken FROM pf_game_players WHERE game_id = g.id AND status = 'in';
  IF taken >= g.spots_needed THEN RETURN jsonb_build_object('result', 'full'); END IF;

  fee := coalesce(pf_guest_fee(g.id), 0);
  owes := fee > 0 AND prior.payment_status IS DISTINCT FROM 'paid';
  IF owes AND NOT pf_card_ready(g.club_id) THEN
    RETURN jsonb_build_object('result', 'cant_pay');
  END IF;

  SELECT * INTO c FROM pf_guest_contacts WHERE id = l.contact_id;
  IF prior.id IS NOT NULL THEN
    UPDATE pf_game_players
       SET status = 'in', joined_at = now(), left_at = NULL,
           payment_status = CASE WHEN owes THEN 'pending' ELSE payment_status END,
           amount_cents   = CASE WHEN owes THEN fee ELSE amount_cents END,
           pay_hold_until = CASE WHEN owes THEN now() + interval '30 minutes' ELSE NULL END
     WHERE id = prior.id;
    seat := prior.id;
  ELSE
    INSERT INTO pf_game_players (game_id, club_id, person_id, user_id, status, via, guest_name, guest_contact_id, joined_at,
                                 payment_status, amount_cents, pay_hold_until)
    VALUES (g.id, g.club_id, NULL, NULL, 'in', 'email', c.name, c.id, now(),
            CASE WHEN owes THEN 'pending' END,
            CASE WHEN owes THEN fee END,
            CASE WHEN owes THEN now() + interval '30 minutes' END)
    RETURNING id INTO seat;
  END IF;
  UPDATE pf_guest_links SET status = 'in', seat_id = seat, answered_at = now() WHERE token = p_token;

  taken := taken + 1;
  IF taken >= g.spots_needed THEN
    UPDATE pf_games SET status = 'full', filled_at = now(), updated_at = now() WHERE id = g.id;
  END IF;
  RETURN jsonb_build_object(
    'result', 'joined',
    'now_full', taken >= g.spots_needed,
    'name', c.name,
    'seat_id', seat,
    'pay_cents', CASE WHEN owes THEN fee ELSE 0 END
  );
END;
$function$;

-- --------------------------------------------------------------- requests

-- A MEMBER outside the range asks to join. One row per person per game.
CREATE OR REPLACE FUNCTION public.pf_ask_to_join(p_game uuid, p_person uuid, p_level numeric DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  g pf_games%ROWTYPE;
  s pf_game_players%ROWTYPE;
BEGIN
  SELECT * INTO g FROM pf_games WHERE id = p_game FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF pf_poster_person(p_game) = p_person THEN RETURN jsonb_build_object('result', 'own_game'); END IF;
  IF NOT pf_is_person_of_club(g.club_id, p_person) THEN RETURN jsonb_build_object('result', 'not_member'); END IF;
  IF g.status = 'cancelled' THEN RETURN jsonb_build_object('result', 'cancelled'); END IF;
  IF g.status = 'expired' OR g.starts_at <= now() THEN RETURN jsonb_build_object('result', 'past'); END IF;

  SELECT * INTO s FROM pf_game_players WHERE game_id = p_game AND person_id = p_person FOR UPDATE;
  IF FOUND THEN
    IF s.status = 'in' THEN RETURN jsonb_build_object('result', 'already_in'); END IF;
    IF s.status = 'wait' THEN RETURN jsonb_build_object('result', 'already_waiting'); END IF;
    IF s.status = 'asked' THEN RETURN jsonb_build_object('result', 'already_asked'); END IF;
    IF s.status = 'refused' THEN RETURN jsonb_build_object('result', 'refused'); END IF;
    IF s.status = 'out' AND s.removed_by_host THEN RETURN jsonb_build_object('result', 'removed_by_host'); END IF;
  END IF;

  INSERT INTO pf_game_players (game_id, club_id, person_id, user_id, status, via, self_level, joined_at, left_at)
  VALUES (p_game, g.club_id, p_person,
          (SELECT v.user_id FROM cc_vault_players v WHERE v.id = p_person),
          'asked', 'board', p_level, now(), NULL)
  ON CONFLICT (game_id, person_id)
  DO UPDATE SET status = 'asked', self_level = EXCLUDED.self_level, joined_at = now(), left_at = NULL;

  RETURN jsonb_build_object('result', 'asked');
END;
$function$;

-- An OUTSIDER outside the range asks, through their own link.
CREATE OR REPLACE FUNCTION public.pf_guest_ask(p_token text, p_level numeric DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  l pf_guest_links%ROWTYPE;
  g pf_games%ROWTYPE;
  c pf_guest_contacts%ROWTYPE;
  seat uuid;
BEGIN
  SELECT * INTO l FROM pf_guest_links WHERE token = p_token;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  SELECT * INTO g FROM pf_games WHERE id = l.game_id FOR UPDATE;
  IF g.status = 'cancelled' THEN RETURN jsonb_build_object('result', 'cancelled'); END IF;
  IF g.status = 'expired' OR g.starts_at <= now() THEN RETURN jsonb_build_object('result', 'past'); END IF;
  SELECT * INTO l FROM pf_guest_links WHERE token = p_token FOR UPDATE;
  IF l.status = 'in' THEN RETURN jsonb_build_object('result', 'already_in'); END IF;
  IF l.status = 'asked' THEN RETURN jsonb_build_object('result', 'already_asked'); END IF;
  IF l.status = 'refused' THEN RETURN jsonb_build_object('result', 'refused'); END IF;
  IF l.status = 'removed' THEN RETURN jsonb_build_object('result', 'removed'); END IF;

  SELECT * INTO c FROM pf_guest_contacts WHERE id = l.contact_id;
  IF l.seat_id IS NOT NULL AND EXISTS (SELECT 1 FROM pf_game_players WHERE id = l.seat_id) THEN
    UPDATE pf_game_players SET status = 'asked', self_level = p_level, joined_at = now(), left_at = NULL
     WHERE id = l.seat_id;
    seat := l.seat_id;
  ELSE
    INSERT INTO pf_game_players (game_id, club_id, person_id, user_id, status, via, guest_name, guest_contact_id, self_level, joined_at)
    VALUES (g.id, g.club_id, NULL, NULL, 'asked', 'board', c.name, c.id, p_level, now())
    RETURNING id INTO seat;
  END IF;
  UPDATE pf_guest_links SET status = 'asked', seat_id = seat, answered_at = now() WHERE token = p_token;
  RETURN jsonb_build_object('result', 'asked', 'seat_id', seat, 'name', c.name);
END;
$function$;

/*
 * The host answers a request. Yes seats them (a non-member on a public game
 * with a fee gets a held seat and 12 hours to pay -- they may not see the email
 * for a while -- never past the start); no marks it refused, and they cannot
 * ask again for this game.
 */
CREATE OR REPLACE FUNCTION public.pf_answer_request(p_game uuid, p_actor uuid, p_seat uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  g pf_games%ROWTYPE;
  s pf_game_players%ROWTYPE;
  taken integer;
  fee integer := 0;
  owes boolean := false;
  who text;
BEGIN
  SELECT * INTO g FROM pf_games WHERE id = p_game FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF pf_poster_person(p_game) IS DISTINCT FROM p_actor THEN RETURN jsonb_build_object('result', 'not_poster'); END IF;
  IF g.status = 'cancelled' THEN RETURN jsonb_build_object('result', 'cancelled'); END IF;
  IF g.status = 'expired' OR g.starts_at <= now() THEN RETURN jsonb_build_object('result', 'past'); END IF;

  SELECT * INTO s FROM pf_game_players WHERE id = p_seat AND game_id = p_game FOR UPDATE;
  IF NOT FOUND OR s.status <> 'asked' THEN RETURN jsonb_build_object('result', 'not_asked'); END IF;
  who := coalesce(s.guest_name, (SELECT v.full_name FROM cc_vault_players v WHERE v.id = s.person_id), 'A member');

  IF NOT p_approve THEN
    UPDATE pf_game_players SET status = 'refused', left_at = now() WHERE id = p_seat;
    UPDATE pf_guest_links SET status = 'refused', answered_at = now() WHERE seat_id = p_seat;
    RETURN jsonb_build_object('result', 'refused', 'person_id', s.person_id, 'name', who);
  END IF;

  PERFORM pf_release_unpaid(p_game);
  SELECT count(*) INTO taken FROM pf_game_players WHERE game_id = p_game AND status = 'in';
  IF taken >= g.spots_needed THEN RETURN jsonb_build_object('result', 'full'); END IF;

  IF s.person_id IS NULL THEN
    fee := coalesce(pf_guest_fee(p_game), 0);
    owes := fee > 0 AND s.payment_status IS DISTINCT FROM 'paid';
    IF owes AND NOT pf_card_ready(g.club_id) THEN RETURN jsonb_build_object('result', 'cant_pay'); END IF;
  END IF;

  UPDATE pf_game_players
     SET status = 'in', via = 'host', joined_at = now(), left_at = NULL,
         payment_status = CASE WHEN owes THEN 'pending' ELSE payment_status END,
         amount_cents   = CASE WHEN owes THEN fee ELSE amount_cents END,
         pay_hold_until = CASE WHEN owes THEN least(now() + interval '12 hours', g.starts_at) ELSE NULL END
   WHERE id = p_seat;
  UPDATE pf_guest_links SET status = 'in', answered_at = now() WHERE seat_id = p_seat;

  taken := taken + 1;
  IF taken >= g.spots_needed THEN
    UPDATE pf_games SET status = 'full', filled_at = now(), updated_at = now() WHERE id = p_game;
  END IF;
  RETURN jsonb_build_object(
    'result', 'approved',
    'person_id', s.person_id,
    'name', who,
    'now_full', taken >= g.spots_needed,
    'pay_cents', CASE WHEN owes THEN fee ELSE 0 END
  );
END;
$function$;

-- ------------------------------------------------------------ money landed

/*
 * Square confirmed the guest fee (lib/squareConnect settleClubPayment, scoped
 * to the club whose account took the money). A held seat becomes theirs. If
 * the hold had already run out, they are re-seated when there is still room;
 * otherwise 'paid_no_seat' -- the club owes them a refund, and the caller says
 * so.
 */
CREATE OR REPLACE FUNCTION public.pf_seat_paid(p_seat uuid, p_club uuid, p_order text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  s pf_game_players%ROWTYPE;
  g pf_games%ROWTYPE;
  taken integer;
BEGIN
  SELECT * INTO s FROM pf_game_players WHERE id = p_seat AND club_id = p_club;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  SELECT * INTO g FROM pf_games WHERE id = s.game_id FOR UPDATE;
  SELECT * INTO s FROM pf_game_players WHERE id = p_seat FOR UPDATE;
  IF s.payment_status = 'paid' THEN RETURN jsonb_build_object('result', 'already_paid', 'game_id', g.id); END IF;

  UPDATE pf_game_players
     SET payment_status = 'paid', paid_at = now(), pay_hold_until = NULL,
         square_order_id = coalesce(p_order, square_order_id)
   WHERE id = p_seat;

  IF s.status = 'in' THEN
    RETURN jsonb_build_object('result', 'paid', 'game_id', g.id, 'name', s.guest_name, 'now_full', g.status = 'full');
  END IF;

  IF g.status IN ('cancelled', 'expired') OR g.starts_at <= now() THEN
    RETURN jsonb_build_object('result', 'paid_no_seat', 'game_id', g.id, 'name', s.guest_name);
  END IF;
  SELECT count(*) INTO taken FROM pf_game_players WHERE game_id = g.id AND status = 'in';
  IF taken >= g.spots_needed THEN
    RETURN jsonb_build_object('result', 'paid_no_seat', 'game_id', g.id, 'name', s.guest_name);
  END IF;

  UPDATE pf_game_players SET status = 'in', joined_at = now(), left_at = NULL WHERE id = p_seat;
  UPDATE pf_guest_links SET status = 'in', answered_at = now() WHERE seat_id = p_seat;
  taken := taken + 1;
  IF taken >= g.spots_needed THEN
    UPDATE pf_games SET status = 'full', filled_at = now(), updated_at = now() WHERE id = g.id;
  END IF;
  RETURN jsonb_build_object('result', 'paid', 'reseated', true, 'game_id', g.id, 'name', s.guest_name,
                            'now_full', taken >= g.spots_needed);
END;
$function$;

-- ------------------------------------------------------------------ grants

REVOKE ALL ON FUNCTION public.pf_guest_fee(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_card_ready(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_release_unpaid(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_guest_claim(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_ask_to_join(uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_guest_ask(text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_answer_request(uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_seat_paid(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pf_guest_fee(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_card_ready(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_release_unpaid(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_guest_claim(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_ask_to_join(uuid, uuid, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_guest_ask(text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_answer_request(uuid, uuid, uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_seat_paid(uuid, uuid, text) TO service_role;
