-- The digital menu becomes part of the plans (team pricing sheet, Dec 2026):
--   level      none | display (a menu to look at) | orders (customers build an order to show)
--   Starter    none, add-on: display +249 or orders +449 a month
--   Growth     display included, add-on: orders +299 a month
--   Pro/Scale  orders included
--   Menu plans "Menu" 299 and "Menu with ordering" 599 a month, no loyalty card; extra branch 150
-- Annual = 10 months. What a shop has (merchants.services) now follows its subscription; shops
-- that had a service before this pricing keep it through an override the Perks team can see.

-- ------------------------------------------------------------------ two new entitlements
CREATE OR REPLACE FUNCTION entitlement_value_ok(k text,t text,i integer,b boolean,e text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=public,pg_temp AS $$
 SELECT CASE
  WHEN k IN ('max_branches','max_staff','max_active_programs','manual_messages_per_month') THEN
   (t='int' AND i IS NOT NULL AND i BETWEEN 0 AND 100000 AND b IS NULL AND e IS NULL)
   OR (t='unlimited' AND i IS NULL AND b IS NULL AND e IS NULL)
  WHEN k IN ('merchant_branding','apple_wallet','google_wallet','web_card','qr_enrollment','nfc_enrollment',
             'data_export_csv','customer_segments','custom_card_template','loyalty_card') THEN
   t='bool' AND b IS NOT NULL AND i IS NULL AND e IS NULL
  WHEN k='reminders' THEN t='enum' AND e IN ('reward_near','all') AND i IS NULL AND b IS NULL
  WHEN k='analytics_level' THEN t='enum' AND e IN ('basic','branches','advanced') AND i IS NULL AND b IS NULL
  WHEN k='support_level' THEN t='enum' AND e IN ('standard','priority','account_manager','sla') AND i IS NULL AND b IS NULL
  WHEN k='digital_menu' THEN t='enum' AND e IN ('none','display','orders') AND i IS NULL AND b IS NULL
  ELSE false END
$$;

CREATE OR REPLACE FUNCTION entitlement_rank(k text,value_type text,int_value integer,bool_value boolean,enum_value text)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT CASE value_type
  WHEN 'unlimited' THEN 9223372036854775807
  WHEN 'int' THEN int_value
  WHEN 'bool' THEN CASE WHEN bool_value THEN 1 ELSE 0 END
  ELSE coalesce(array_position(CASE k
    WHEN 'analytics_level' THEN ARRAY['basic','branches','advanced']
    WHEN 'reminders' THEN ARRAY['reward_near','all']
    WHEN 'support_level' THEN ARRAY['standard','priority','account_manager','sla']
    WHEN 'digital_menu' THEN ARRAY['none','display','orders']
    ELSE ARRAY[]::text[] END,enum_value),-1)
 END
$$;

-- ------------------------------------------------------------------ menu add-ons
ALTER TABLE plan_addons DROP CONSTRAINT plan_addons_key_check,
 ADD CONSTRAINT plan_addons_key_check CHECK (key IN ('extra_branch','extra_staff','menu_display','menu_orders'));
ALTER TABLE subscription_addons DROP CONSTRAINT subscription_addons_key_check,
 ADD CONSTRAINT subscription_addons_key_check CHECK (key IN ('extra_branch','extra_staff','menu_display','menu_orders'));
ALTER TABLE plan_requests DROP CONSTRAINT plan_requests_addon_key_check,
 ADD CONSTRAINT plan_requests_addon_key_check CHECK (addon_key IN ('extra_branch','extra_staff','menu_display','menu_orders'));
-- A menu add-on is one menu: never more than one of each.
ALTER TABLE subscription_addons ADD CONSTRAINT subscription_addons_one_menu
 CHECK (key NOT IN ('menu_display','menu_orders') OR quantity = 1);

-- ------------------------------------------------------------------ the catalog
INSERT INTO plans(key,name_ar,name_en,sort_order,is_public,is_custom) VALUES
 ('menu','المنيو','Menu',5,true,false),
 ('menu_orders','المنيو بالطلبات','Menu with ordering',6,true,false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO plan_prices(plan_id,currency,billing_period,amount_minor,setup_fee_per_branch_minor)
SELECT p.id,'EGP',v.period,v.amount,0 FROM plans p JOIN (VALUES
 ('menu','monthly',29900),('menu','annual',299000),
 ('menu_orders','monthly',59900),('menu_orders','annual',599000)
) v(key,period,amount) ON v.key=p.key
WHERE NOT EXISTS (SELECT 1 FROM plan_prices x WHERE x.plan_id=p.id AND x.currency='EGP' AND x.billing_period=v.period AND x.is_active);

-- The menu plans carry the smallest loyalty limits so they are never offered as a loyalty upgrade.
INSERT INTO plan_entitlements(plan_id,key,value_type,int_value,bool_value,enum_value)
SELECT p.id,v.k,v.t,v.i,v.b,v.e FROM plans p JOIN (VALUES
 ('menu','max_branches','int',1,NULL::boolean,NULL),('menu','max_staff','int',3,NULL,NULL),
 ('menu','max_active_programs','int',0,NULL,NULL),('menu','manual_messages_per_month','int',0,NULL,NULL),
 ('menu','loyalty_card','bool',NULL,false,NULL),('menu','digital_menu','enum',NULL,NULL,'display'),
 ('menu_orders','max_branches','int',1,NULL,NULL),('menu_orders','max_staff','int',3,NULL,NULL),
 ('menu_orders','max_active_programs','int',0,NULL,NULL),('menu_orders','manual_messages_per_month','int',0,NULL,NULL),
 ('menu_orders','loyalty_card','bool',NULL,false,NULL),('menu_orders','digital_menu','enum',NULL,NULL,'orders')
) v(key,k,t,i,b,e) ON v.key=p.key
ON CONFLICT (plan_id,key) DO NOTHING;

-- Every other plan has the loyalty card; the menu follows the pricing sheet.
INSERT INTO plan_entitlements(plan_id,key,value_type,bool_value)
SELECT id,'loyalty_card','bool',true FROM plans WHERE key NOT IN ('menu','menu_orders')
ON CONFLICT (plan_id,key) DO NOTHING;
INSERT INTO plan_entitlements(plan_id,key,value_type,enum_value)
SELECT id,'digital_menu','enum',CASE key WHEN 'growth' THEN 'display'
  WHEN 'pro' THEN 'orders' WHEN 'scale' THEN 'orders' WHEN 'enterprise' THEN 'orders' ELSE 'none' END
FROM plans WHERE key NOT IN ('menu','menu_orders')
ON CONFLICT (plan_id,key) DO NOTHING;

INSERT INTO plan_addons(plan_id,key,currency,unit_amount_minor,max_total)
SELECT p.id,v.addon,'EGP',v.amount,v.cap FROM plans p JOIN (VALUES
 ('starter','menu_display',24900,1),('starter','menu_orders',44900,1),
 ('growth','menu_orders',29900,1),
 ('menu','extra_branch',15000,10),('menu_orders','extra_branch',15000,10)
) v(key,addon,amount,cap) ON v.key=p.key
ON CONFLICT (plan_id,key,currency) DO NOTHING;

-- ------------------------------------------------------------------ effective values
-- As before, plus: a menu add-on lifts the plan's menu level (never lowers it).
CREATE OR REPLACE FUNCTION entitlements_effective_rows(mid uuid)
RETURNS TABLE(key text,value_type text,int_value integer,bool_value boolean,enum_value text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH sub AS (SELECT plan_id,currency,
   CASE WHEN snapshot_until>clock_timestamp() THEN entitlements_snapshot END AS snap
   FROM merchant_subscriptions WHERE merchant_id=mid),
 planned AS (
  SELECT x.key,(x.v->>'value_type') AS value_type,(x.v->>'int_value')::int AS int_value,
   (x.v->>'bool_value')::boolean AS bool_value,(x.v->>'enum_value') AS enum_value
  FROM sub CROSS JOIN LATERAL jsonb_each(merge_entitlement_snapshots(sub.snap,plan_entitlement_snapshot(sub.plan_id))) AS x(key,v)),
 menu_addon AS (
  SELECT CASE WHEN EXISTS(SELECT 1 FROM subscription_addons WHERE merchant_id=mid AND key='menu_orders') THEN 'orders'
   WHEN EXISTS(SELECT 1 FROM subscription_addons WHERE merchant_id=mid AND key='menu_display') THEN 'display' END AS level),
 base AS (
  SELECT e.key,e.value_type,
   CASE WHEN e.value_type='int' THEN least(
    e.int_value+coalesce((SELECT a.quantity FROM subscription_addons a WHERE a.merchant_id=mid AND a.key=addon.k),0),
    -- An add-on never lifts a limit past its plan's cap (e.g. Scale: 10 branches in total).
    coalesce((SELECT greatest(c.max_total,e.int_value) FROM plan_addons c
      WHERE c.plan_id=sub.plan_id AND c.key=addon.k AND c.currency=sub.currency AND c.max_total IS NOT NULL),2147483647))
   END AS int_value,e.bool_value,
   CASE WHEN e.key='digital_menu' AND menu_addon.level IS NOT NULL
     AND entitlement_rank('digital_menu','enum',NULL,NULL,menu_addon.level)
       > entitlement_rank('digital_menu','enum',NULL,NULL,e.enum_value)
    THEN menu_addon.level ELSE e.enum_value END AS enum_value
  FROM planned e CROSS JOIN sub CROSS JOIN menu_addon
  CROSS JOIN LATERAL (SELECT CASE e.key WHEN 'max_branches' THEN 'extra_branch' WHEN 'max_staff' THEN 'extra_staff' END AS k) addon),
 ov AS (
  SELECT o.key,o.value_type,o.int_value,o.bool_value,o.enum_value FROM entitlement_overrides o
  WHERE o.merchant_id=mid AND o.revoked_at IS NULL AND (o.expires_at IS NULL OR o.expires_at>clock_timestamp()))
 SELECT coalesce(ov.key,base.key),
  CASE WHEN ov.key IS NOT NULL THEN ov.value_type ELSE base.value_type END,
  CASE WHEN ov.key IS NOT NULL THEN ov.int_value ELSE base.int_value END,
  CASE WHEN ov.key IS NOT NULL THEN ov.bool_value ELSE base.bool_value END,
  CASE WHEN ov.key IS NOT NULL THEN ov.enum_value ELSE base.enum_value END
 FROM base FULL JOIN ov ON ov.key=base.key
$$;

-- ------------------------------------------------------------------ what the shop has
-- The menu level the shop pays for; a shop without a subscription row (old pilots) keeps the
-- full menu it was given by hand.
CREATE FUNCTION merchant_menu_level(mid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM merchant_subscriptions WHERE merchant_id=mid) THEN 'orders'
  ELSE coalesce((SELECT enum_value FROM entitlements_effective_rows(mid) WHERE key='digital_menu'),'none') END
$$;
REVOKE ALL ON FUNCTION merchant_menu_level(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION merchant_menu_level(uuid) TO nuqta_runtime;

CREATE FUNCTION subscription_services(mid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH v AS (
  SELECT coalesce((SELECT bool_value FROM entitlements_effective_rows(mid) WHERE key='loyalty_card'),true) AS card,
         coalesce((SELECT enum_value FROM entitlements_effective_rows(mid) WHERE key='digital_menu'),'none')<>'none' AS menu)
 SELECT CASE WHEN card AND menu THEN 'both' WHEN menu THEN 'menu' ELSE 'loyalty' END FROM v
$$;
REVOKE ALL ON FUNCTION subscription_services(uuid) FROM PUBLIC;

-- Keeps merchants.services in step with the subscription. The revision is left alone so an
-- owner's open edit of the shop identity never conflicts with a billing change.
CREATE FUNCTION sync_merchant_services(mid uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 UPDATE merchants m SET services=s.v
 FROM (SELECT subscription_services(mid) AS v) s
 WHERE m.id=mid AND EXISTS(SELECT 1 FROM merchant_subscriptions WHERE merchant_id=mid) AND m.services IS DISTINCT FROM s.v
$$;
REVOKE ALL ON FUNCTION sync_merchant_services(uuid) FROM PUBLIC;

CREATE FUNCTION services_follow_subscription() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM sync_merchant_services(CASE WHEN TG_OP='DELETE' THEN OLD.merchant_id ELSE NEW.merchant_id END);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION services_follow_subscription() FROM PUBLIC;
CREATE TRIGGER services_follow_subscription AFTER INSERT OR UPDATE ON merchant_subscriptions
 FOR EACH ROW EXECUTE FUNCTION services_follow_subscription();
CREATE TRIGGER services_follow_addons AFTER INSERT OR UPDATE OR DELETE ON subscription_addons
 FOR EACH ROW EXECUTE FUNCTION services_follow_subscription();
CREATE TRIGGER services_follow_overrides AFTER INSERT OR UPDATE ON entitlement_overrides
 FOR EACH ROW EXECUTE FUNCTION services_follow_subscription();

-- The Perks team sets what a shop has by hand (setup, special deals): the difference from its
-- plan becomes overrides on the two entitlements, visible and revocable on the billing page.
CREATE FUNCTION set_merchant_services(mid uuid, wanted text, why text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE card boolean; level text;
BEGIN
 IF NOT is_platform_admin() THEN RAISE EXCEPTION 'NQ:FORBIDDEN'; END IF;
 IF wanted NOT IN ('both','loyalty','menu') THEN RAISE EXCEPTION 'NQ:VALIDATION_FAILED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM merchant_subscriptions WHERE merchant_id=mid) THEN
  UPDATE merchants SET services=wanted WHERE id=mid;
  RETURN wanted;
 END IF;
 UPDATE entitlement_overrides SET revoked_at=clock_timestamp(),revoked_by=app_user()
 WHERE merchant_id=mid AND key IN ('loyalty_card','digital_menu') AND revoked_at IS NULL;
 SELECT coalesce((SELECT bool_value FROM entitlements_effective_rows(mid) WHERE key='loyalty_card'),true),
        coalesce((SELECT enum_value FROM entitlements_effective_rows(mid) WHERE key='digital_menu'),'none')
   INTO card, level;
 IF card IS DISTINCT FROM (wanted<>'menu') THEN
  INSERT INTO entitlement_overrides(merchant_id,key,value_type,bool_value,reason,created_by)
  VALUES(mid,'loyalty_card','bool',wanted<>'menu',left(why,500),app_user());
 END IF;
 IF wanted<>'loyalty' AND level='none' THEN
  INSERT INTO entitlement_overrides(merchant_id,key,value_type,enum_value,reason,created_by)
  VALUES(mid,'digital_menu','enum','orders',left(why,500),app_user());
 ELSIF wanted='loyalty' AND level<>'none' THEN
  INSERT INTO entitlement_overrides(merchant_id,key,value_type,enum_value,reason,created_by)
  VALUES(mid,'digital_menu','enum','none',left(why,500),app_user());
 END IF;
 PERFORM sync_merchant_services(mid);
 RETURN (SELECT services FROM merchants WHERE id=mid);
END $$;
REVOKE ALL ON FUNCTION set_merchant_services(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_merchant_services(uuid,text,text) TO nuqta_runtime;

-- ------------------------------------------------------------------ the menu page
-- A display-only menu has no order list.
CREATE OR REPLACE FUNCTION published_merchant_menu(code_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'merchant', jsonb_build_object(
      'id', m.id, 'name', m.name, 'logoAssetId', m.logo_asset_id,
      'primary', m.primary_color, 'accent', m.accent_color, 'surface', m.surface_color,
      'font', m.brand_font),
    'loyalty', menu_loyalty(m.id),
    'ordering', merchant_menu_level(m.id) <> 'display',
    'menu', mm.published)
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND m.status IN ('active', 'trial') AND m.services <> 'loyalty'
$$;

-- The team's glance at the menu also says whether customers can build an order.
CREATE OR REPLACE FUNCTION staff_menu_summary(merchant_arg uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'code', CASE WHEN mm.published IS NOT NULL THEN mm.public_code END,
    'created', mm.merchant_id IS NOT NULL,
    'published', coalesce(mm.published IS NOT NULL, false),
    'changes', coalesce(mm.published IS NOT NULL AND mm.draft IS DISTINCT FROM mm.published, false),
    'ordering', merchant_menu_level(m.id) <> 'display',
    'categories', (SELECT count(*) FROM jsonb_array_elements(coalesce(coalesce(mm.published, mm.draft)->'categories', '[]'::jsonb)) c
                   WHERE jsonb_array_length(coalesce(c->'items', '[]'::jsonb)) > 0),
    'items', (SELECT count(*) FROM jsonb_array_elements(coalesce(coalesce(mm.published, mm.draft)->'categories', '[]'::jsonb)) c,
              jsonb_array_elements(coalesce(c->'items', '[]'::jsonb)) i))
  FROM merchants m LEFT JOIN merchant_menus mm ON mm.merchant_id = m.id
  WHERE m.id = merchant_arg AND m.services <> 'loyalty' AND tenant_access(m.id)
$$;

-- ------------------------------------------------------------------ existing shops
-- Nothing a shop has today is taken away: what its plan does not cover becomes an override.
-- One statement reads every shop's services before any override (and its trigger) lands.
WITH before AS (
 SELECT m.id,m.services,merchant_menu_level(m.id) AS level
 FROM merchants m JOIN merchant_subscriptions s ON s.merchant_id=m.id
)
INSERT INTO entitlement_overrides(merchant_id,key,value_type,bool_value,enum_value,reason)
SELECT id,'loyalty_card','bool',false,NULL,'Menu-only shop before menu pricing (Dec 2026)'
FROM before WHERE services='menu'
UNION ALL
SELECT id,'digital_menu','enum',NULL,'orders','Had the menu before menu pricing (Dec 2026)'
FROM before WHERE services IN ('both','menu') AND level='none';
-- Shops whose plan now includes the menu (Growth, Pro, Scale) get it in their dashboard.
SELECT sync_merchant_services(merchant_id) FROM merchant_subscriptions;
