-- What customers do on a shop's live menu, counted without knowing who they are: the menu was
-- opened, an item was opened, an order was confirmed to show the cashier. A visitor is a random
-- id kept on the phone, never a person, phone number or card.
CREATE TABLE menu_events (
  id bigserial PRIMARY KEY,
  merchant_id uuid NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('open', 'item', 'order')),
  visitor uuid NOT NULL,
  item_id uuid,
  -- An order: [{ "id": item, "count": n }], only items on the live menu.
  lines jsonb,
  at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'item') = (item_id IS NOT NULL)),
  CHECK ((kind = 'order') = (lines IS NOT NULL))
);
CREATE INDEX menu_events_merchant_at ON menu_events (merchant_id, at);
CREATE INDEX menu_events_visitor ON menu_events (visitor, at);
REVOKE ALL ON menu_events FROM PUBLIC;
ALTER TABLE menu_events ENABLE ROW LEVEL SECURITY;
-- No policy: the runtime role reaches it only through the two functions below.

CREATE FUNCTION record_menu_event(code_arg text, kind_arg text, visitor_arg uuid,
                                  item_arg uuid, lines_arg jsonb) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  shop uuid;
  live jsonb;
  clean jsonb;
BEGIN
  SELECT mm.merchant_id, mm.published INTO shop, live
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND m.status IN ('active', 'trial') AND m.services <> 'loyalty';
  IF shop IS NULL OR kind_arg NOT IN ('open', 'item', 'order') THEN
    RETURN false;
  END IF;
  -- One phone flooding the counts is ignored rather than refused.
  IF (SELECT count(*) FROM menu_events WHERE visitor = visitor_arg AND at > now() - interval '1 day') >= 500 THEN
    RETURN false;
  END IF;
  IF kind_arg = 'open' THEN
    -- Reopening the menu within half an hour is the same visit.
    IF EXISTS (SELECT 1 FROM menu_events WHERE merchant_id = shop AND visitor = visitor_arg
               AND kind = 'open' AND at > now() - interval '30 minutes') THEN
      RETURN false;
    END IF;
    -- Counts older than about 13 months are not needed; trimmed as the shop's menu is used.
    DELETE FROM menu_events WHERE merchant_id = shop AND at < now() - interval '400 days';
    INSERT INTO menu_events (merchant_id, kind, visitor) VALUES (shop, 'open', visitor_arg);
  ELSIF kind_arg = 'item' THEN
    IF item_arg IS NULL OR NOT jsonb_path_exists(live, '$.categories[*].items[*].id ? (@ == $id)',
                                                 jsonb_build_object('id', item_arg::text)) THEN
      RETURN false;
    END IF;
    IF EXISTS (SELECT 1 FROM menu_events WHERE merchant_id = shop AND visitor = visitor_arg
               AND kind = 'item' AND item_id = item_arg AND at > now() - interval '10 minutes') THEN
      RETURN false;
    END IF;
    INSERT INTO menu_events (merchant_id, kind, visitor, item_id) VALUES (shop, 'item', visitor_arg, item_arg);
  ELSE
    IF jsonb_typeof(lines_arg) IS DISTINCT FROM 'array' OR jsonb_array_length(lines_arg) > 60 THEN
      RETURN false;
    END IF;
    SELECT jsonb_agg(jsonb_build_object('id', l.id, 'count', l.count) ORDER BY l.id) INTO clean
    FROM (
      SELECT (x->>'id')::uuid AS id, sum(least(greatest((x->>'count')::int, 1), 99))::int AS count
      FROM jsonb_array_elements(lines_arg) x
      WHERE x->>'id' ~ '^[0-9a-f-]{36}$' AND x->>'count' ~ '^[0-9]{1,3}$'
        AND jsonb_path_exists(live, '$.categories[*].items[*].id ? (@ == $id)',
                              jsonb_build_object('id', x->>'id'))
      GROUP BY 1
    ) l;
    IF clean IS NULL THEN
      RETURN false;
    END IF;
    -- Tapping confirm twice is one order.
    IF EXISTS (SELECT 1 FROM menu_events WHERE merchant_id = shop AND visitor = visitor_arg
               AND kind = 'order' AND lines = clean AND at > now() - interval '5 minutes') THEN
      RETURN false;
    END IF;
    INSERT INTO menu_events (merchant_id, kind, visitor, lines) VALUES (shop, 'order', visitor_arg, clean);
  END IF;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION record_menu_event(text, text, uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_menu_event(text, text, uuid, uuid, jsonb) TO nuqta_runtime;

-- The menu's numbers for the shop's team: this period, the same length before it, today in the
-- shop's own time zone, and the items customers look at and order most.
CREATE FUNCTION menu_stats(merchant_arg uuid, days_arg integer) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH shop AS (
    SELECT m.id,
           (date_trunc('day', now() AT TIME ZONE m.timezone) AT TIME ZONE m.timezone) AS today,
           coalesce(mm.published, mm.draft) AS menu
    FROM merchants m LEFT JOIN merchant_menus mm ON mm.merchant_id = m.id
    WHERE m.id = merchant_arg AND m.services <> 'loyalty' AND tenant_access(m.id)
      AND days_arg BETWEEN 1 AND 366
  ), bounds AS (
    SELECT id, today, menu, today - (days_arg - 1) * interval '1 day' AS start,
           today - (2 * days_arg - 1) * interval '1 day' AS before
    FROM shop
  ), ev AS (
    SELECT e.* FROM menu_events e, bounds b WHERE e.merchant_id = b.id AND e.at >= b.before
  ), names AS (
    SELECT (i->>'id')::uuid AS id, i->'name' AS name
    FROM bounds b, jsonb_array_elements(coalesce(b.menu->'categories', '[]'::jsonb)) c,
         jsonb_array_elements(coalesce(c->'items', '[]'::jsonb)) i
  ), ordered AS (
    SELECT (l->>'id')::uuid AS id, sum((l->>'count')::int) AS count
    FROM ev, bounds b, jsonb_array_elements(ev.lines) l
    WHERE ev.kind = 'order' AND ev.at >= b.start GROUP BY 1
  ), viewed AS (
    SELECT item_id AS id, count(*) AS count FROM ev, bounds b
    WHERE ev.kind = 'item' AND ev.at >= b.start GROUP BY 1
  ), top AS (
    SELECT n.id, n.name, coalesce(v.count, 0) AS views, coalesce(o.count, 0) AS ordered
    FROM names n LEFT JOIN viewed v ON v.id = n.id LEFT JOIN ordered o ON o.id = n.id
    WHERE coalesce(v.count, 0) + coalesce(o.count, 0) > 0
    ORDER BY ordered DESC, views DESC LIMIT 5
  )
  SELECT jsonb_build_object(
    'days', days_arg,
    'period', jsonb_build_object(
      'visitors', (SELECT count(DISTINCT visitor) FROM ev WHERE kind = 'open' AND at >= b.start),
      'opens', (SELECT count(*) FROM ev WHERE kind = 'open' AND at >= b.start),
      'itemViews', (SELECT count(*) FROM ev WHERE kind = 'item' AND at >= b.start),
      'orders', (SELECT count(*) FROM ev WHERE kind = 'order' AND at >= b.start),
      'orderedItems', coalesce((SELECT sum(count) FROM ordered), 0)),
    'previous', jsonb_build_object(
      'visitors', (SELECT count(DISTINCT visitor) FROM ev WHERE kind = 'open' AND at < b.start),
      'orders', (SELECT count(*) FROM ev WHERE kind = 'order' AND at < b.start)),
    'today', jsonb_build_object(
      'visitors', (SELECT count(DISTINCT visitor) FROM ev WHERE kind = 'open' AND at >= b.today),
      'orders', (SELECT count(*) FROM ev WHERE kind = 'order' AND at >= b.today)),
    'top', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'views', views,
                                                         'ordered', ordered)
                                      ORDER BY ordered DESC, views DESC)
                     FROM top), '[]'::jsonb))
  FROM bounds b
$$;
REVOKE ALL ON FUNCTION menu_stats(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION menu_stats(uuid, integer) TO nuqta_runtime;
