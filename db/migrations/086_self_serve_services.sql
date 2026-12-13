-- Self-service sign-up sells the loyalty card, the digital menu, or both (Dec 2026).
-- A sign-up picks a plan and, on Starter or Growth, a menu add-on; the order carries both, the
-- subscription keeps the plan price and the add-on as its own row, and what the shop has follows
-- them (migration 085). A menu-only shop gets no stamp program and no enrollment QR.
-- Renewals now charge the plan and its add-ons: before, an add-on was never renewed.

ALTER TABLE merchant_onboarding_orders
 ADD COLUMN menu_addon text CHECK (menu_addon IN ('menu_display','menu_orders')),
 ADD COLUMN menu_addon_minor integer CHECK (menu_addon_minor BETWEEN 0 AND 100000000),
 ADD CONSTRAINT merchant_onboarding_orders_menu_addon_price
  CHECK ((menu_addon IS NULL) = (menu_addon_minor IS NULL));
GRANT INSERT (menu_addon, menu_addon_minor) ON merchant_onboarding_orders TO nuqta_runtime;

-- Every plan a shop can start on by itself, with the menu add-ons each one takes.
CREATE OR REPLACE FUNCTION merchant_onboarding_monthly_plans()
 RETURNS TABLE(plan_id uuid, plan_key text, name_ar text, name_en text, amount_minor integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
 SELECT p.id,p.key,p.name_ar,p.name_en,pr.amount_minor
 FROM plans p JOIN plan_prices pr ON pr.plan_id=p.id
 WHERE p.key IN ('starter','growth','pro','menu','menu_orders')
   AND p.is_public AND p.is_active AND NOT p.is_custom
   AND pr.is_active AND pr.currency='EGP' AND pr.billing_period='monthly'
   AND pr.amount_minor > 0
 ORDER BY p.sort_order,p.key
$function$;

CREATE FUNCTION merchant_onboarding_menu_addons()
 RETURNS TABLE(plan_key text, addon_key text, amount_minor integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
 SELECT p.key,a.key,a.unit_amount_minor
 FROM plan_addons a JOIN plans p ON p.id=a.plan_id
 WHERE a.key IN ('menu_display','menu_orders') AND a.is_active AND a.currency='EGP' AND a.unit_amount_minor>0
   AND p.key IN ('starter','growth','pro') AND p.is_public AND p.is_active
 ORDER BY p.sort_order,a.key
$function$;
REVOKE ALL ON FUNCTION merchant_onboarding_menu_addons() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION merchant_onboarding_menu_addons() TO nuqta_runtime;

CREATE FUNCTION subscription_addons_minor(mid uuid) RETURNS integer
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
 SELECT coalesce(sum(quantity*unit_amount_minor),0)::integer FROM subscription_addons WHERE merchant_id=mid
$function$;
REVOKE ALL ON FUNCTION subscription_addons_minor(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION subscription_addons_minor(uuid) TO nuqta_runtime;

CREATE OR REPLACE FUNCTION public.publish_merchant_onboarding(draft_arg uuid, revision_arg integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 d merchant_onboarding_drafts;
 o merchant_onboarding_orders;
 owner_row users;
 settings jsonb;
 mid uuid;
 bid uuid;
 pid uuid;
 vid uuid;
 sid uuid;
 placement_id uuid;
 code text := replace(gen_random_uuid()::text, '-', '');
 slug text;
 plan_key text;
 services text;
 plan_price integer;
 starts timestamptz := clock_timestamp();
 trial boolean := false;
BEGIN
 SELECT * INTO d FROM merchant_onboarding_drafts WHERE id=draft_arg AND owner_id=app_user() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND'; END IF;
 IF d.publication IS NOT NULL THEN RETURN d.publication; END IF;
 IF d.revision<>revision_arg THEN RAISE EXCEPTION 'NQ:REVISION_CONFLICT'; END IF;
 SELECT * INTO owner_row FROM users WHERE id=d.owner_id AND status='active' AND email IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND'; END IF;
 SELECT * INTO o FROM merchant_onboarding_orders
 WHERE draft_id=d.id AND receipt_key IS NOT NULL AND rejected_at IS NULL
 ORDER BY confirmed_at DESC NULLS LAST, created_at DESC, id DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN
  IF NOT onboarding_trial_available() THEN RAISE EXCEPTION 'NQ:ONBOARDING_RECEIPT_REQUIRED'; END IF;
  SELECT * INTO o FROM merchant_onboarding_orders
  WHERE draft_id=d.id AND receipt_key IS NULL AND rejected_at IS NULL
  ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ:ONBOARDING_RECEIPT_REQUIRED'; END IF;
  trial:=true;
 END IF;
 IF o.confirmed_at IS NULL AND onboarding_owner_needs_review(d.owner_id) THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_REVIEW_REQUIRED';
 END IF;
 SELECT key INTO plan_key FROM plans WHERE id=o.plan_id AND is_active AND is_public;
 IF plan_key IS NULL OR plan_key NOT IN ('starter','growth','pro','menu','menu_orders') THEN
  RAISE EXCEPTION 'NQ:PLAN_LIMIT';
 END IF;
 settings:=d.details->'setup';
 IF coalesce(length(trim(d.details->>'name')),0)<2 OR settings IS NULL
    OR coalesce(length(trim(settings->>'branchName')),0)<2 OR coalesce(length(trim(settings->>'branchAddress')),0)<2 THEN
  RAISE EXCEPTION 'NQ:VALIDATION_FAILED';
 END IF;

 mid:=gen_random_uuid();
 slug:='shop-' || replace(mid::text,'-','');
 INSERT INTO merchants(id,slug,name,contact_email,primary_color,accent_color,surface_color)
 VALUES(mid,slug,d.details->>'name',owner_row.email,settings->>'cardColor','#ddd3a7','#f5f1e7');
 INSERT INTO feature_entitlements(merchant_id,plan,max_branches,max_staff,max_programs,max_customers,billing_required)
 VALUES(mid,CASE WHEN plan_key IN ('menu','menu_orders') THEN 'starter' ELSE plan_key END,1,3,1,500,false);
 UPDATE entitlement_overrides SET revoked_at=clock_timestamp(),revoked_by=d.owner_id
 WHERE merchant_id=mid AND revoked_at IS NULL;
 plan_price:=o.amount_minor-coalesce(o.menu_addon_minor,0);
 IF trial THEN
  UPDATE merchant_subscriptions
  SET plan_id=o.plan_id,status='trialing',price_minor=plan_price,
      trial_ends_at=starts+interval '14 days',current_period_start=NULL,current_period_end=NULL
  WHERE merchant_id=mid;
  INSERT INTO subscription_events(merchant_id,actor_id,event_type,after,reason)
  VALUES(mid,d.owner_id,'subscription.trial_started',
   jsonb_build_object('status','trialing','plan',plan_key,'days',14),'Self-service sign-up');
 ELSE
  UPDATE merchant_subscriptions
  SET plan_id=o.plan_id,status='active',price_minor=plan_price,
      current_period_start=starts,current_period_end=starts+make_interval(days=>o.duration_days)
  WHERE merchant_id=mid;
  UPDATE merchant_onboarding_orders SET period_start=starts,period_end=starts+make_interval(days=>o.duration_days)
  WHERE id=o.id;
 END IF;
 IF o.menu_addon IS NOT NULL THEN
  INSERT INTO subscription_addons(merchant_id,key,quantity,unit_amount_minor)
  VALUES(mid,o.menu_addon,1,o.menu_addon_minor);
 END IF;
 -- What the shop has follows its plan and add-ons (migration 085 keeps merchants.services in step).
 services:=subscription_services(mid);
 IF services<>'menu' AND (coalesce(length(trim(settings->>'rewardTitle')),0)<2
    OR coalesce((settings->>'threshold')::integer,0) NOT BETWEEN 2 AND 50) THEN
  RAISE EXCEPTION 'NQ:VALIDATION_FAILED';
 END IF;
 INSERT INTO branches(merchant_id,name,address) VALUES(mid,settings->>'branchName',settings->>'branchAddress')
 RETURNING id INTO bid;
 INSERT INTO staff_memberships(merchant_id,user_id,email,name,role)
 VALUES(mid,d.owner_id,owner_row.email,owner_row.display_name,'owner') RETURNING id INTO sid;
 INSERT INTO staff_branch_grants(merchant_id,staff_id,branch_id) VALUES(mid,sid,bid);
 -- A menu-only shop has no stamp program and no enrollment QR.
 IF services<>'menu' THEN
 INSERT INTO programs(merchant_id,name) VALUES(mid,d.details->>'name') RETURNING id INTO pid;
 INSERT INTO program_versions(merchant_id,program_id,version,threshold,max_per_tx,reward_title,reward_terms,validity_days)
 VALUES(mid,pid,1,(settings->>'threshold')::integer,1,settings->>'rewardTitle',settings->>'rewardTitle',30)
 RETURNING id INTO vid;
 INSERT INTO program_branches(merchant_id,program_version_id,branch_id) VALUES(mid,vid,bid);
 UPDATE programs SET current_version_id=vid WHERE id=pid;
 INSERT INTO placements(merchant_id,branch_id,label,kind,public_code,created_by)
 VALUES(mid,bid,settings->>'branchName','stand',code,d.owner_id) RETURNING id INTO placement_id;
 INSERT INTO placement_events(merchant_id,placement_id,actor_id,action,reason)
 VALUES(mid,placement_id,d.owner_id,'requested','QR generated by self-service onboarding');
 ELSE
  code:=NULL;
 END IF;
 INSERT INTO audit_events(actor_id,merchant_id,action,target_id,detail)
 VALUES(d.owner_id,mid,'merchant.onboarding.published',mid,
  jsonb_build_object('orderId',o.id,'services',services,'paymentStatus',CASE WHEN trial THEN 'trial' ELSE onboarding_payment_status(o) END));
 UPDATE merchant_onboarding_drafts SET merchant_id=mid,published_order_id=o.id,
  publication=jsonb_build_object('merchantId',mid,'placementId',placement_id,'code',code,'services',services)
 WHERE id=d.id RETURNING publication INTO d.publication;
 RETURN d.publication;
END $function$;

CREATE OR REPLACE FUNCTION public.start_subscription_renewal(merchant_arg uuid, recipient_arg text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d merchant_onboarding_drafts; s merchant_subscriptions; open_id uuid;
BEGIN
 SELECT * INTO d FROM merchant_onboarding_drafts
 WHERE merchant_id=merchant_arg AND owner_id=app_user() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND'; END IF;
 IF NOT EXISTS (SELECT 1 FROM merchants WHERE id=merchant_arg AND status='active') THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_BLOCKED';
 END IF;
 SELECT id INTO open_id FROM merchant_onboarding_orders
 WHERE draft_id=d.id AND purpose='renewal' AND receipt_key IS NULL AND rejected_at IS NULL
 ORDER BY created_at DESC LIMIT 1;
 IF open_id IS NOT NULL THEN RETURN open_id; END IF;
 IF EXISTS (SELECT 1 FROM merchant_onboarding_orders WHERE draft_id=d.id AND confirmed_at IS NULL
            AND (receipt_key IS NOT NULL OR rejected_at IS NOT NULL))
    OR onboarding_owner_needs_review(d.owner_id) THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_BLOCKED';
 END IF;
 SELECT * INTO s FROM merchant_subscriptions WHERE merchant_id=merchant_arg FOR UPDATE;
 IF NOT FOUND OR (s.current_period_end IS NULL AND s.trial_ends_at IS NULL) OR s.price_minor<=0 OR s.currency<>'EGP'
    OR s.billing_period<>'monthly' THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_BLOCKED';
 END IF;
 IF s.current_period_end IS NOT NULL AND s.current_period_end>clock_timestamp()+interval '7 days' THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_TOO_EARLY';
 END IF;
 INSERT INTO merchant_onboarding_orders(draft_id,plan_id,amount_minor,currency,duration_days,recipient_account,purpose)
 VALUES(d.id,s.plan_id,s.price_minor+subscription_addons_minor(merchant_arg),'EGP',30,recipient_arg,'renewal')
 RETURNING id INTO open_id;
 RETURN open_id;
END $function$;
