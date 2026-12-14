-- Orders sent from the shop's live menu (the "menu with ordering" plan).
--  * A customer builds an order on the menu and sends it. Prices and names are taken from the
--    published menu by the API before this is called; the row keeps them as they were.
--  * Each order gets a short number for the day in the shop's own time zone (#1, #2, ...).
--  * The shop's team (owner, manager, cashier) sees new orders and moves them along:
--    new -> accepted -> ready -> completed, or rejected.
--  * The customer's phone follows its own order with a secret token; there is no customer account.
-- Additive: one table, functions and a grant. The running release never touches it.

CREATE TABLE menu_orders (
  id uuid PRIMARY KEY,
  merchant_id uuid NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  day date NOT NULL,
  number integer NOT NULL CHECK (number BETWEEN 1 AND 100000),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'accepted', 'ready', 'completed', 'rejected')),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 30),
  item_count integer NOT NULL CHECK (item_count BETWEEN 1 AND 200),
  total bigint NOT NULL CHECK (total >= 0),
  label text CHECK (char_length(label) <= 40),
  note text CHECK (char_length(note) <= 200),
  visitor uuid NOT NULL,
  token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (merchant_id, day, number)
);
CREATE INDEX menu_orders_open ON menu_orders (merchant_id, created_at)
  WHERE status IN ('new', 'accepted', 'ready');
CREATE INDEX menu_orders_merchant_at ON menu_orders (merchant_id, created_at DESC);
CREATE INDEX menu_orders_visitor ON menu_orders (visitor, created_at);
REVOKE ALL ON menu_orders FROM PUBLIC;
ALTER TABLE menu_orders ENABLE ROW LEVEL SECURITY;
-- The shop's team reads its orders and moves them along; nobody else reaches the table directly.
CREATE POLICY menu_orders_team ON menu_orders TO nuqta_runtime
  USING (tenant_access(merchant_id)) WITH CHECK (tenant_access(merchant_id));
GRANT SELECT, UPDATE (status, updated_at, decided_by) ON menu_orders TO nuqta_runtime;

-- The live menu an order is priced from, and the shop it goes to. Null when the menu is not
-- published, the shop is not open for business or its plan has no ordering.
CREATE FUNCTION menu_order_target(code_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('merchantId', m.id, 'menu', mm.published)
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND m.status IN ('active', 'trial') AND m.services <> 'loyalty'
    AND merchant_menu_level(m.id) NOT IN ('display', 'none')
$$;
REVOKE ALL ON FUNCTION menu_order_target(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION menu_order_target(text) TO nuqta_runtime;

-- Writes the order. Returns its id and number, the existing one for a repeated send
-- (same id), or null when the menu closed for orders meanwhile or the phone sent too many.
CREATE FUNCTION place_menu_order(code_arg text, id_arg uuid, visitor_arg uuid, token_hash_arg text,
                                 lines_arg jsonb, item_count_arg integer, total_arg bigint,
                                 label_arg text, note_arg text) RETURNS jsonb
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
    RETURN jsonb_build_object('id', existing.id, 'number', existing.number, 'repeated', true);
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
  -- A phone flooding a shop with orders: at most 6 in 10 minutes and 30 a day.
  IF (SELECT count(*) FROM menu_orders WHERE visitor = visitor_arg AND created_at > now() - interval '10 minutes') >= 6
     OR (SELECT count(*) FROM menu_orders WHERE visitor = visitor_arg AND created_at > now() - interval '1 day') >= 30 THEN
    RETURN jsonb_build_object('limited', true);
  END IF;
  today := (now() AT TIME ZONE zone)::date;
  -- One numbering per shop per day; the lock keeps two orders from taking the same number.
  PERFORM pg_advisory_xact_lock(hashtextextended('menu_orders:' || shop::text || ':' || today::text, 0));
  SELECT coalesce(max(number), 0) + 1 INTO next_number FROM menu_orders WHERE merchant_id = shop AND day = today;
  INSERT INTO menu_orders (id, merchant_id, day, number, lines, item_count, total, label, note, visitor, token_hash)
  VALUES (id_arg, shop, today, next_number, lines_arg, item_count_arg, total_arg,
          nullif(btrim(label_arg), ''), nullif(btrim(note_arg), ''), visitor_arg, token_hash_arg);
  -- Ring the team's phones (best effort, through the existing cashier push job).
  INSERT INTO outbox_events (merchant_id, event_type, aggregate_id, payload, dedupe_key)
  VALUES (shop, 'menu.order.push', id_arg, jsonb_build_object('kind', 'menu_order'), 'menu-order-push:' || id_arg)
  ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO eid;
  IF eid IS NOT NULL THEN
    INSERT INTO background_jobs (merchant_id, outbox_id, kind) VALUES (shop, eid, 'cashier_push')
    ON CONFLICT (outbox_id, kind) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('id', id_arg, 'number', next_number, 'repeated', false);
END
$$;
REVOKE ALL ON FUNCTION place_menu_order(text, uuid, uuid, text, jsonb, integer, bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION place_menu_order(text, uuid, uuid, text, jsonb, integer, bigint, text, text) TO nuqta_runtime;

-- The customer's phone follows its own order, by the menu's code, the order id and its token.
CREATE FUNCTION public_menu_order(code_arg text, id_arg uuid, token_hash_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'total', o.total,
                            'createdAt', o.created_at, 'updatedAt', o.updated_at)
  FROM menu_orders o JOIN merchant_menus mm ON mm.merchant_id = o.merchant_id
  WHERE o.id = id_arg AND mm.public_code = code_arg AND o.token_hash = token_hash_arg
    AND o.created_at > now() - interval '2 days'
$$;
REVOKE ALL ON FUNCTION public_menu_order(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_menu_order(text, uuid, text) TO nuqta_runtime;

-- Who to ring for a new order, read at send time: active staff of the shop, signed in on a live
-- session, with notifications on. Nobody once the order was handled.
CREATE FUNCTION push_targets_for_menu_order(order_arg uuid)
RETURNS TABLE(sub_id uuid, endpoint text, p256dh text, auth text, language text, branch_name text,
              alias text, match_number integer, quantity integer, title text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT ON (p.id) p.id, p.endpoint, p.p256dh, p.auth, p.language, m.name, o.label,
         o.number, o.item_count, NULL::text
  FROM menu_orders o
  JOIN merchants m ON m.id = o.merchant_id AND m.status IN ('active', 'trial')
  JOIN staff_memberships s ON s.merchant_id = o.merchant_id AND s.role IN ('owner', 'manager', 'cashier')
    AND s.status = 'active'
  JOIN users u ON u.id = s.user_id AND u.status = 'active'
  JOIN push_subscriptions p ON p.user_id = u.id
  JOIN sessions se ON se.id = p.session_id AND se.user_id = u.id AND se.revoked_at IS NULL
    AND se.expires_at > clock_timestamp() AND se.credential_version = u.password_version
  WHERE o.id = order_arg AND o.status = 'new' AND o.created_at > now() - interval '30 minutes'
  ORDER BY p.id LIMIT 100
$$;
REVOKE ALL ON FUNCTION push_targets_for_menu_order(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION push_targets_for_menu_order(uuid) TO nuqta_worker;
