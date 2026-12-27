-- One rule for "does this menu take orders", and the menu the owner picks with a plan change.
--
--  * merchant_ordering(): the customers' menu, the shop's screens and the order checks now ask the same
--    question. It is exactly what the order checks already answered, so no shop starts or stops
--    receiving orders. Only what the shop's own screens say changes: a shop closed for payment, or
--    with no menu in its plan, was told that it takes orders while every order was refused.
--  * plan_requests.menu_choice: the menu picked with the new plan, so it needs no second request.
--  * merchant_subscriptions.pending_menu*: a smaller menu than the shop has now waits for the end of the
--    paid (or trial) period, and the menu of a scheduled downgrade lands together with it.
--
-- Additive: nullable columns without a default and new functions. No existing row is changed or deleted.
--
-- Going back (after a backup). The previous release runs unchanged on this schema, so deploying it is
-- enough. To remove the schema too, with that release running:
--   1. In published_merchant_menu(text) put back
--        merchant_menu_level(m.id) <> 'display' AND merchant_service_open(m.id)
--      in menu_order_target, place_branch_menu_order and place_menu_order put back
--        merchant_menu_level(m.id) NOT IN ('display', 'none') AND merchant_service_open(m.id)
--      in staff_menu_summary(uuid) put back  merchant_menu_level(m.id) <> 'display'  and drop 'level';
--      in advance_subscription_states() put back  RETURN moved;
--   2. DROP FUNCTION land_menu_choices(), choose_plan_menu(uuid,text,text), apply_menu_choice(uuid,text),
--        merchant_ordering(uuid);
--   3. Read the choices still waiting first (SELECT merchant_id,pending_menu,pending_menu_at FROM
--        merchant_subscriptions WHERE pending_menu IS NOT NULL) and apply them by hand on their date, then
--      ALTER TABLE merchant_subscriptions DROP COLUMN pending_menu, DROP COLUMN pending_menu_at,
--        DROP COLUMN pending_menu_plan_id;  ALTER TABLE plan_requests DROP COLUMN menu_choice;
--   4. DELETE FROM schema_migrations WHERE name='094_menu_ordering_choice.sql';

CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

-- ------------------------------------------------------------------ one rule for ordering
CREATE FUNCTION merchant_ordering(mid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT merchant_menu_level(mid)='orders' AND merchant_service_open(mid)
$$;
REVOKE ALL ON FUNCTION merchant_ordering(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION merchant_ordering(uuid) TO nuqta_runtime;

SELECT pg_temp.patch_function('published_merchant_menu(text)',
 $o$merchant_menu_level(m.id) <> 'display' AND merchant_service_open(m.id)$o$,$n$merchant_ordering(m.id)$n$);
SELECT pg_temp.patch_function('staff_menu_summary(uuid)',
 $o$'ordering', merchant_menu_level(m.id) <> 'display'$o$,
 $n$'ordering', merchant_ordering(m.id), 'level', merchant_menu_level(m.id)$n$);
SELECT pg_temp.patch_function(sig,
 $o$merchant_menu_level(m.id) NOT IN ('display', 'none') AND merchant_service_open(m.id)$o$,$n$merchant_ordering(m.id)$n$)
FROM (VALUES
 ('menu_order_target(text)'::regprocedure),
 ('place_branch_menu_order(text,uuid,uuid,text,jsonb,integer,bigint,text,text,uuid)'::regprocedure),
 ('place_menu_order(text,uuid,uuid,text,jsonb,integer,bigint,text,text)'::regprocedure)) v(sig);

-- ------------------------------------------------------------------ the menu picked with a plan
ALTER TABLE plan_requests
 ADD COLUMN menu_choice text CHECK (menu_choice IN ('none','display','orders')),
 ADD CONSTRAINT plan_requests_menu_choice_kind CHECK (menu_choice IS NULL OR kind='change_plan');
ALTER TABLE merchant_subscriptions
 ADD COLUMN pending_menu text CHECK (pending_menu IN ('none','display','orders')),
 ADD COLUMN pending_menu_at timestamptz,
 ADD COLUMN pending_menu_plan_id uuid REFERENCES plans(id),
 ADD CONSTRAINT merchant_subscriptions_pending_menu CHECK (
  (pending_menu IS NULL)=(pending_menu_at IS NULL) AND (pending_menu IS NULL)=(pending_menu_plan_id IS NULL));

-- Puts the shop's menu add-on where the choice asks, at the price of the shop's plan. What the plan
-- itself includes is never bought again. False when the plan does not sell that menu.
CREATE FUNCTION apply_menu_choice(mid uuid,choice text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s merchant_subscriptions; included text; wanted text; price integer;
BEGIN
 SELECT * INTO s FROM merchant_subscriptions WHERE merchant_id=mid FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT enum_value INTO included FROM plan_entitlements WHERE plan_id=s.plan_id AND key='digital_menu';
 wanted:=CASE WHEN choice='orders' AND coalesce(included,'none')<>'orders' THEN 'menu_orders'
              WHEN choice='display' AND coalesce(included,'none')='none' THEN 'menu_display' END;
 IF wanted IS NOT NULL THEN
  SELECT unit_amount_minor INTO price FROM plan_addons
  WHERE plan_id=s.plan_id AND key=wanted AND currency=s.currency AND is_active;
  IF price IS NULL THEN RETURN false; END IF;
 END IF;
 DELETE FROM subscription_addons WHERE merchant_id=mid AND key IN ('menu_display','menu_orders') AND key IS DISTINCT FROM wanted;
 IF wanted IS NOT NULL THEN
  INSERT INTO subscription_addons(merchant_id,key,quantity,unit_amount_minor) VALUES(mid,wanted,1,price)
  ON CONFLICT(merchant_id,key) DO UPDATE SET unit_amount_minor=excluded.unit_amount_minor,updated_at=clock_timestamp();
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION apply_menu_choice(uuid,text) FROM PUBLIC;

-- Right after change_merchant_plan for an approved request. More menu starts now; less menu waits until
-- the period the shop already has is over; with a scheduled plan the menu waits for the plan's date.
CREATE FUNCTION choose_plan_menu(mid uuid,choice text,why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s merchant_subscriptions; now_level text; land_at timestamptz; land_plan uuid; ranks CONSTANT text[]:=ARRAY['none','display','orders'];
BEGIN
 IF NOT is_platform_admin() THEN RAISE EXCEPTION 'NQ:FORBIDDEN'; END IF;
 IF choice IS NULL OR NOT choice=ANY(ranks) THEN RAISE EXCEPTION 'NQ:VALIDATION_FAILED'; END IF;
 SELECT * INTO s FROM merchant_subscriptions WHERE merchant_id=mid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND'; END IF;
 now_level:=merchant_menu_level(mid);
 IF s.pending_plan_id IS NOT NULL THEN
  land_at:=s.pending_effective_at; land_plan:=s.pending_plan_id;
 ELSIF array_position(ranks,choice)<array_position(ranks,now_level)
   AND coalesce(s.current_period_end,s.trial_ends_at)>clock_timestamp() THEN
  land_at:=coalesce(s.current_period_end,s.trial_ends_at); land_plan:=s.plan_id;
 ELSIF NOT apply_menu_choice(mid,choice) THEN
  RAISE EXCEPTION 'NQ:ADDON_NOT_IN_PLAN';
 END IF;
 UPDATE merchant_subscriptions SET
  pending_menu=CASE WHEN land_at IS NOT NULL THEN choice END,pending_menu_at=land_at,pending_menu_plan_id=land_plan,
  updated_at=clock_timestamp() WHERE merchant_id=mid;
 INSERT INTO subscription_events(merchant_id,actor_id,event_type,before,after,reason)
 VALUES(mid,app_user(),CASE WHEN land_at IS NULL THEN 'subscription.menu_changed' ELSE 'subscription.menu_scheduled' END,
  jsonb_build_object('menu',now_level),jsonb_build_object('menu',choice,'effectiveAt',land_at),left(why,500));
 RETURN jsonb_build_object('menu',choice,'effectiveAt',land_at);
END $$;
REVOKE ALL ON FUNCTION choose_plan_menu(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION choose_plan_menu(uuid,text,text) TO nuqta_runtime;

-- The billing calendar lands waiting menu choices, after the plans they came with.
CREATE FUNCTION land_menu_choices() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s merchant_subscriptions; before_level text; landed integer:=0; done boolean;
BEGIN
 FOR s IN SELECT * FROM merchant_subscriptions WHERE pending_menu_at<=clock_timestamp() FOR UPDATE SKIP LOCKED LOOP
  before_level:=merchant_menu_level(s.merchant_id);
  -- A choice made for a plan the shop did not move to in the end is dropped, not applied.
  done:=s.plan_id=s.pending_menu_plan_id AND apply_menu_choice(s.merchant_id,s.pending_menu);
  UPDATE merchant_subscriptions SET pending_menu=NULL,pending_menu_at=NULL,pending_menu_plan_id=NULL,updated_at=clock_timestamp()
  WHERE merchant_id=s.merchant_id;
  IF done THEN
   INSERT INTO subscription_events(merchant_id,event_type,before,after,reason)
   VALUES(s.merchant_id,'subscription.menu_changed',jsonb_build_object('menu',before_level),
    jsonb_build_object('menu',s.pending_menu),'The menu chosen with the plan reached its date');
   landed:=landed+1;
  END IF;
 END LOOP;
 RETURN landed;
END $$;
REVOKE ALL ON FUNCTION land_menu_choices() FROM PUBLIC;
SELECT pg_temp.patch_function('advance_subscription_states()','RETURN moved;','RETURN moved+land_menu_choices();');
