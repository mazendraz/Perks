-- Menu orders go to one branch, record the payment, and can earn one loyalty stamp.
--  * Each order belongs to the branch whose menu QR the customer scanned (or the shop's only
--    active branch). The server decides the branch; when the branch has a map position the
--    customer's phone must be inside its zone at send time (checked by the API, as for stamps).
--  * Numbers restart per branch per day, so "#4" is clear inside the branch.
--  * Staff see and move only the orders of their own branches; the owner sees every branch.
--    Orders sent before this migration have no branch: they are not given one, and stay visible
--    to the whole team as before.
--  * Payment is its own step (who collected it, when). An order is handed over only once paid,
--    and a paid order can no longer be rejected.
--  * After payment the customer's phone may add one stamp to their card at this shop: one stamp
--    per order, under the same daily limits as every other visit stamp.
-- Additive for the running release: new columns, new functions; place_menu_order is kept until
-- the next release so the one still running during the deploy keeps working.

CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

ALTER TABLE menu_orders
  ADD COLUMN branch_id uuid,
  ADD COLUMN paid_at timestamptz,
  ADD COLUMN paid_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN stamp_transaction_id uuid UNIQUE,
  ADD CONSTRAINT menu_orders_branch FOREIGN KEY (merchant_id, branch_id) REFERENCES branches(merchant_id, id),
  ADD CONSTRAINT menu_orders_stamp FOREIGN KEY (merchant_id, stamp_transaction_id) REFERENCES loyalty_transactions(merchant_id, id),
  ADD CONSTRAINT menu_orders_paid_by_needs_time CHECK (paid_by IS NULL OR paid_at IS NOT NULL),
  ADD CONSTRAINT menu_orders_paid_not_rejected CHECK (status <> 'rejected' OR paid_at IS NULL),
  ADD CONSTRAINT menu_orders_stamp_needs_payment CHECK (stamp_transaction_id IS NULL OR paid_at IS NOT NULL);
-- Numbering per branch per day (orders without a branch keep their own sequence).
ALTER TABLE menu_orders DROP CONSTRAINT menu_orders_merchant_id_day_number_key;
CREATE UNIQUE INDEX menu_orders_branch_number ON menu_orders
  (merchant_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), day, number);
CREATE INDEX menu_orders_branch_open ON menu_orders (merchant_id, branch_id, created_at)
  WHERE status IN ('new', 'accepted', 'ready');
GRANT UPDATE (paid_at, paid_by) ON menu_orders TO nuqta_runtime;

-- A stamp from a paid menu order is a visit like a scan or an approved request.
ALTER TABLE loyalty_transactions DROP CONSTRAINT loyalty_transactions_source_check;
ALTER TABLE loyalty_transactions ADD CONSTRAINT loyalty_transactions_source_check
 CHECK(source IN ('scan','request','correction','redemption','auto','welcome','revoke','reset','order'));
ALTER TABLE loyalty_transactions DROP CONSTRAINT loyalty_transactions_check;
ALTER TABLE loyalty_transactions ADD CONSTRAINT loyalty_transactions_check CHECK(type<>'award' OR (quantity>0 AND
 (purchase_id IS NOT NULL OR source IN ('auto','welcome','order') OR (source='request' AND receipt_note IS NOT NULL))));
ALTER TABLE loyalty_transactions DROP CONSTRAINT staff_required_unless_automatic;
ALTER TABLE loyalty_transactions ADD CONSTRAINT staff_required_unless_automatic
 CHECK(staff_id IS NOT NULL OR (type='award' AND source IN ('auto','welcome','order')));
-- One daily limit across every source of visit stamps.
SELECT pg_temp.patch_function('collection_eligibility(uuid,integer)',
 'source IN (''scan'',''request'',''auto'')',
 'source IN (''scan'',''request'',''auto'',''order'')');
SELECT pg_temp.patch_function('card_never_stamped(uuid)',
 'source IN (''scan'',''request'',''auto'')',
 'source IN (''scan'',''request'',''auto'',''order'')');

-- The live menu also lists the branches that take orders (no positions: the server checks those).
CREATE OR REPLACE FUNCTION published_merchant_menu(code_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'merchant', jsonb_build_object(
      'id', m.id, 'name', m.name, 'logoAssetId', m.logo_asset_id,
      'primary', m.primary_color, 'accent', m.accent_color, 'surface', m.surface_color,
      'font', m.brand_font),
    'loyalty', menu_loyalty(m.id),
    'ordering', merchant_menu_level(m.id) <> 'display',
    'branches', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name,
                   'address', b.address, 'located', b.latitude IS NOT NULL) ORDER BY b.name, b.id), '[]'::jsonb)
                 FROM branches b WHERE b.merchant_id = m.id AND b.status = 'active'),
    'menu', mm.published)
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND m.status IN ('active', 'trial') AND m.services <> 'loyalty'
$$;

-- The branch an order from this menu goes to, with what the API needs for the location check.
-- With no branch named, the shop's only active branch; null when the branch is unknown, paused,
-- or the shop has several branches and none was named.
CREATE FUNCTION menu_order_branch(code_arg text, branch_arg uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH shop AS (
    SELECT m.id FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
    WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
  ), open_branches AS (
    SELECT b.* FROM branches b JOIN shop ON b.merchant_id = shop.id WHERE b.status = 'active'
  )
  SELECT jsonb_build_object('id', b.id, 'name', b.name, 'latitude', b.latitude,
                            'longitude', b.longitude, 'radius', b.geofence_radius_m,
                            'maxAccuracy', coalesce(s.max_accuracy_m, 100))
  FROM open_branches b LEFT JOIN stamp_collection_settings s ON s.merchant_id = b.merchant_id
  WHERE CASE WHEN branch_arg IS NULL THEN (SELECT count(*) FROM open_branches) = 1
             ELSE b.id = branch_arg END
$$;
REVOKE ALL ON FUNCTION menu_order_branch(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION menu_order_branch(text, uuid) TO nuqta_runtime;

-- Writes the order for one branch. Same rules as place_menu_order (repeated send, per-phone
-- limits, push), with the number counted inside the branch.
CREATE FUNCTION place_branch_menu_order(code_arg text, id_arg uuid, visitor_arg uuid, token_hash_arg text,
                                        lines_arg jsonb, item_count_arg integer, total_arg bigint,
                                        label_arg text, note_arg text, branch_arg uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  shop uuid;
  zone text;
  today date;
  next_number integer;
  existing menu_orders;
  eid uuid;
BEGIN
  SELECT * INTO existing FROM menu_orders WHERE id = id_arg;
  IF FOUND THEN
    IF existing.visitor <> visitor_arg OR existing.token_hash <> token_hash_arg THEN
      RETURN NULL;
    END IF;
    RETURN jsonb_build_object('id', existing.id, 'number', existing.number, 'total', existing.total,
                              'repeated', true);
  END IF;
  SELECT m.id, m.timezone INTO shop, zone
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND m.status IN ('active', 'trial') AND m.services <> 'loyalty'
    AND merchant_menu_level(m.id) NOT IN ('display', 'none')
  FOR SHARE OF m;
  IF shop IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM branches WHERE merchant_id = shop AND id = branch_arg AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('branch', false);
  END IF;
  -- A phone flooding a shop with orders: at most 6 in 10 minutes and 30 a day.
  IF (SELECT count(*) FROM menu_orders WHERE visitor = visitor_arg AND created_at > now() - interval '10 minutes') >= 6
     OR (SELECT count(*) FROM menu_orders WHERE visitor = visitor_arg AND created_at > now() - interval '1 day') >= 30 THEN
    RETURN jsonb_build_object('limited', true);
  END IF;
  today := (now() AT TIME ZONE zone)::date;
  -- One numbering per branch per day; the lock keeps two orders from taking the same number.
  PERFORM pg_advisory_xact_lock(hashtextextended('menu_orders:' || shop::text || ':' || branch_arg::text || ':' || today::text, 0));
  SELECT coalesce(max(number), 0) + 1 INTO next_number FROM menu_orders
  WHERE merchant_id = shop AND branch_id = branch_arg AND day = today;
  INSERT INTO menu_orders (id, merchant_id, branch_id, day, number, lines, item_count, total, label, note, visitor, token_hash)
  VALUES (id_arg, shop, branch_arg, today, next_number, lines_arg, item_count_arg, total_arg,
          nullif(btrim(label_arg), ''), nullif(btrim(note_arg), ''), visitor_arg, token_hash_arg);
  INSERT INTO outbox_events (merchant_id, event_type, aggregate_id, payload, dedupe_key)
  VALUES (shop, 'menu.order.push', id_arg, jsonb_build_object('kind', 'menu_order'), 'menu-order-push:' || id_arg)
  ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO eid;
  IF eid IS NOT NULL THEN
    INSERT INTO background_jobs (merchant_id, outbox_id, kind) VALUES (shop, eid, 'cashier_push')
    ON CONFLICT (outbox_id, kind) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('id', id_arg, 'number', next_number, 'total', total_arg, 'repeated', false);
END
$$;
REVOKE ALL ON FUNCTION place_branch_menu_order(text, uuid, uuid, text, jsonb, integer, bigint, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION place_branch_menu_order(text, uuid, uuid, text, jsonb, integer, bigint, text, text, uuid) TO nuqta_runtime;

-- What the customer's phone sees: also the branch, whether it was paid and stamped.
-- Followed for as long as the team may still see the order.
CREATE OR REPLACE FUNCTION public_menu_order(code_arg text, id_arg uuid, token_hash_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'total', o.total,
                            'createdAt', o.created_at, 'updatedAt', o.updated_at,
                            'branchName', b.name, 'paid', o.paid_at IS NOT NULL,
                            'stamped', o.stamp_transaction_id IS NOT NULL)
  FROM menu_orders o JOIN merchant_menus mm ON mm.merchant_id = o.merchant_id
  LEFT JOIN branches b ON b.merchant_id = o.merchant_id AND b.id = o.branch_id
  WHERE o.id = id_arg AND mm.public_code = code_arg AND o.token_hash = token_hash_arg
    AND (o.status IN ('new', 'accepted', 'ready') OR o.created_at > now() - interval '2 days')
$$;

-- Ring only the staff of the order's branch (the owner always); an order without a branch
-- rings the whole team as before.
CREATE OR REPLACE FUNCTION push_targets_for_menu_order(order_arg uuid)
RETURNS TABLE(sub_id uuid, endpoint text, p256dh text, auth text, language text, branch_name text,
              alias text, match_number integer, quantity integer, title text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT ON (p.id) p.id, p.endpoint, p.p256dh, p.auth, p.language,
         coalesce(b.name, m.name), o.label, o.number, o.item_count, NULL::text
  FROM menu_orders o
  JOIN merchants m ON m.id = o.merchant_id AND m.status IN ('active', 'trial')
  LEFT JOIN branches b ON b.merchant_id = o.merchant_id AND b.id = o.branch_id
  JOIN staff_memberships s ON s.merchant_id = o.merchant_id AND s.role IN ('owner', 'manager', 'cashier')
    AND s.status = 'active'
  JOIN users u ON u.id = s.user_id AND u.status = 'active'
  JOIN push_subscriptions p ON p.user_id = u.id
  JOIN sessions se ON se.id = p.session_id AND se.user_id = u.id AND se.revoked_at IS NULL
    AND se.expires_at > clock_timestamp() AND se.credential_version = u.password_version
  WHERE o.id = order_arg AND o.status = 'new' AND o.created_at > now() - interval '30 minutes'
    AND (o.branch_id IS NULL OR s.role = 'owner' OR EXISTS (
      SELECT 1 FROM staff_branch_grants g
      WHERE g.staff_id = s.id AND g.merchant_id = s.merchant_id AND g.branch_id = o.branch_id))
  ORDER BY p.id LIMIT 100
$$;

-- The customer adds one stamp for a paid order to their own card at the same shop. The order's
-- secret token proves it is their order; the card is their own signed-in card. Every limit of a
-- visit stamp applies, re-checked under the card's lock. Returns the stamp, or why there is none.
CREATE FUNCTION stamp_menu_order(order_arg uuid, token_hash_arg text, member_arg uuid, operation_arg uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ms memberships; o menu_orders; s stamp_collection_settings; ver program_versions; verdict jsonb; result jsonb;
BEGIN
 SELECT * INTO ms FROM memberships WHERE id=member_arg AND user_id=app_user() AND status='active' AND customer_scope_ok(merchant_id) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND';END IF;
 IF NOT EXISTS(SELECT 1 FROM operations WHERE id=operation_arg AND actor_id=app_user() AND merchant_id=ms.merchant_id AND status='processing') THEN RAISE EXCEPTION 'NQ:FORBIDDEN';END IF;
 SELECT * INTO o FROM menu_orders WHERE id=order_arg AND merchant_id=ms.merchant_id AND token_hash=token_hash_arg FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND';END IF;
 IF o.stamp_transaction_id IS NOT NULL THEN RETURN jsonb_build_object('eligible',false,'reason','already_stamped');END IF;
 IF o.paid_at IS NULL THEN RETURN jsonb_build_object('eligible',false,'reason','not_paid');END IF;
 IF o.branch_id IS NULL THEN RETURN jsonb_build_object('eligible',false,'reason','no_branch');END IF;
 IF o.paid_at < clock_timestamp()-interval '1 day' THEN RETURN jsonb_build_object('eligible',false,'reason','expired');END IF;
 IF NOT merchant_earning_allowed(ms.merchant_id) THEN RETURN jsonb_build_object('eligible',false,'reason','earning_paused');END IF;
 SELECT * INTO s FROM stamp_collection_settings WHERE merchant_id=ms.merchant_id FOR SHARE;
 PERFORM 1 FROM loyalty_accounts WHERE membership_id=ms.id FOR UPDATE;
 SELECT v.* INTO ver FROM program_versions v JOIN programs p ON p.id=ms.program_id WHERE v.id=ms.program_version_id AND p.status='active';
 IF NOT FOUND OR ver.starts_at>clock_timestamp() OR (ver.ends_at IS NOT NULL AND ver.ends_at<=clock_timestamp()) THEN
  RETURN jsonb_build_object('eligible',false,'reason','program_inactive');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM program_branches WHERE merchant_id=ms.merchant_id AND program_version_id=ms.program_version_id AND branch_id=o.branch_id) THEN
  RETURN jsonb_build_object('eligible',false,'reason','other_branch');
 END IF;
 verdict:=collection_eligibility(ms.id,least(s.default_stamps,ver.max_per_tx));
 IF NOT (verdict->>'eligible')::boolean THEN RETURN verdict;END IF;
 result:=post_automatic_stamps(ms,o.branch_id,least(s.default_stamps,ver.max_per_tx),operation_arg,'order',app_user());
 UPDATE menu_orders SET stamp_transaction_id=(result->>'transactionId')::uuid WHERE id=o.id;
 RETURN jsonb_build_object('eligible',true)||result;
END $$;
REVOKE ALL ON FUNCTION stamp_menu_order(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stamp_menu_order(uuid,text,uuid,uuid) TO nuqta_runtime;
