-- Product decision (2026-11-30): a shop that signs up on the site starts on a 14-day free trial of
-- the plan it picked, at that plan's price. No transfer is needed to go live; the owner pays from
-- My plan at any time during the trial, and the paid month starts when the trial ends. A trial
-- that ends unpaid stops new stamps (cards, stamps and data are kept) until the owner pays.
-- One trial per owner: an owner who already published a shop, or whose earlier transfer was
-- rejected and never put right, pays before going live as before.
CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

-- May the signed-in owner start a free trial with their open draft?
CREATE FUNCTION onboarding_trial_available() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT app_user() IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM merchant_onboarding_drafts
                  WHERE owner_id=app_user() AND merchant_id IS NOT NULL)
  AND NOT onboarding_owner_needs_review(app_user())
$$;
REVOKE ALL ON FUNCTION onboarding_trial_available() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION onboarding_trial_available() TO nuqta_runtime;

-- Publishing: without a submitted transfer, an eligible owner goes live on a trial of the plan in
-- their latest (unpaid) order. A draft that already has a transfer keeps the paid path.
SELECT pg_temp.patch_function('publish_merchant_onboarding(uuid,integer)',
 $o$ starts timestamptz := clock_timestamp();$o$,
 $n$ starts timestamptz := clock_timestamp();
 trial boolean := false;$n$);
SELECT pg_temp.patch_function('publish_merchant_onboarding(uuid,integer)',
 $o$ IF NOT FOUND THEN RAISE EXCEPTION 'NQ:ONBOARDING_RECEIPT_REQUIRED'; END IF;$o$,
 $n$ IF NOT FOUND THEN
  IF NOT onboarding_trial_available() THEN RAISE EXCEPTION 'NQ:ONBOARDING_RECEIPT_REQUIRED'; END IF;
  SELECT * INTO o FROM merchant_onboarding_orders
  WHERE draft_id=d.id AND receipt_key IS NULL AND rejected_at IS NULL
  ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ:ONBOARDING_RECEIPT_REQUIRED'; END IF;
  trial:=true;
 END IF;$n$);
SELECT pg_temp.patch_function('publish_merchant_onboarding(uuid,integer)',
 $o$ UPDATE merchant_subscriptions
 SET plan_id=o.plan_id,status='active',price_minor=o.amount_minor,
     current_period_start=starts,current_period_end=starts+make_interval(days=>o.duration_days)
 WHERE merchant_id=mid;
 UPDATE merchant_onboarding_orders SET period_start=starts,period_end=starts+make_interval(days=>o.duration_days)
 WHERE id=o.id;$o$,
 $n$ IF trial THEN
  UPDATE merchant_subscriptions
  SET plan_id=o.plan_id,status='trialing',price_minor=o.amount_minor,
      trial_ends_at=starts+interval '14 days',current_period_start=NULL,current_period_end=NULL
  WHERE merchant_id=mid;
  INSERT INTO subscription_events(merchant_id,actor_id,event_type,after,reason)
  VALUES(mid,d.owner_id,'subscription.trial_started',
   jsonb_build_object('status','trialing','plan',plan_key,'days',14),'Self-service sign-up');
 ELSE
  UPDATE merchant_subscriptions
  SET plan_id=o.plan_id,status='active',price_minor=o.amount_minor,
      current_period_start=starts,current_period_end=starts+make_interval(days=>o.duration_days)
  WHERE merchant_id=mid;
  UPDATE merchant_onboarding_orders SET period_start=starts,period_end=starts+make_interval(days=>o.duration_days)
  WHERE id=o.id;
 END IF;$n$);
SELECT pg_temp.patch_function('publish_merchant_onboarding(uuid,integer)',
 $o$jsonb_build_object('orderId',o.id,'paymentStatus',onboarding_payment_status(o))$o$,
 $n$jsonb_build_object('orderId',o.id,'paymentStatus',CASE WHEN trial THEN 'trial' ELSE onboarding_payment_status(o) END)$n$);

-- Paying during or after the trial: a trial that never had a paid period may be paid at any time.
SELECT pg_temp.patch_function('start_subscription_renewal(uuid,text)',
 $o$ IF NOT FOUND OR s.current_period_end IS NULL OR s.price_minor<=0$o$,
 $n$ IF NOT FOUND OR (s.current_period_end IS NULL AND s.trial_ends_at IS NULL) OR s.price_minor<=0$n$);
SELECT pg_temp.patch_function('start_subscription_renewal(uuid,text)',
 $o$ IF s.current_period_end>clock_timestamp()+interval '7 days' THEN$o$,
 $n$ IF s.current_period_end IS NOT NULL AND s.current_period_end>clock_timestamp()+interval '7 days' THEN$n$);

-- A payment sent during the trial starts the paid month when the trial ends (after it ends: now),
-- and the subscription leaves the trial at once so the calendar never marks it past due.
SELECT pg_temp.patch_function('activate_onboarding_renewal()',
 $o$ starts:=greatest(coalesce(s.current_period_end,clock_timestamp()),clock_timestamp());$o$,
 $n$ starts:=greatest(coalesce(s.current_period_end,
   CASE WHEN s.status='trialing' THEN s.trial_ends_at END,clock_timestamp()),clock_timestamp());$n$);
SELECT pg_temp.patch_function('activate_onboarding_renewal()',
 $o$   status=CASE WHEN status IN ('past_due','grace') THEN 'active' ELSE status END,
   past_due_since=CASE WHEN status IN ('past_due','grace') THEN NULL ELSE past_due_since END,$o$,
 $n$   status=CASE WHEN status IN ('past_due','grace','trialing') THEN 'active' ELSE status END,
   past_due_since=CASE WHEN status IN ('past_due','grace','trialing') THEN NULL ELSE past_due_since END,$n$);

-- Same as 031, plus: a self-service shop whose trial ended without any paid period stamps no more
-- until it pays. Customers see the usual "paused" message; nothing is deleted.
CREATE OR REPLACE FUNCTION merchant_earning_allowed(mid uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT NOT e.earning_paused FROM feature_entitlements e WHERE e.merchant_id=mid),false)
  AND coalesce((SELECT s.status<>'cancelled'
    AND NOT (s.status IN ('past_due','grace') AND s.current_period_end IS NULL
             AND s.trial_ends_at IS NOT NULL
             AND EXISTS (SELECT 1 FROM merchant_onboarding_drafts d WHERE d.merchant_id=mid))
   FROM merchant_subscriptions s WHERE s.merchant_id=mid),true)
$$;
