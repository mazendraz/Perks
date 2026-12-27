-- Subscription dates the owner can rely on, and the next month priced as the plan it will be.
--
--  * A paid month that ended leaves two days to pay (it was seven) before new stamps and menu orders
--    pause. Shops already in those days keep the seven their email promised (grace_ends_at).
--  * Emails: two days before a trial ends (it was three), five days before a paid month ends, when it
--    ended, and when the shop stopped. Only the trial's first date changes here.
--  * A smaller plan taken during the free trial starts when the trial ends, like during a paid month.
--  * Monthly to annual (or back) on the same plan is now scheduled for the renewal date; before, an
--    approved request changed nothing.
--  * A renewal is priced from the plan, billing period and menu that will be running in it, and an
--    unpaid quote that no longer matches is replaced. Annual subscriptions can be paid here too.
--
-- Additive: nullable columns and functions. The only rows changed are shops past due right now, which
-- get the date they were promised.
--
-- Going back (after a backup): read what is waiting first
--   SELECT merchant_id,pending_billing_period,pending_billing_at FROM merchant_subscriptions WHERE pending_billing_at IS NOT NULL;
-- then restore start_subscription_renewal, change_merchant_plan, advance_subscription_states and
-- queue_subscription_notices from the backup's schema, DROP FUNCTION next_period_quote(uuid), and
--   ALTER TABLE merchant_subscriptions DROP COLUMN grace_ends_at, DROP COLUMN pending_billing_period, DROP COLUMN pending_billing_at;
--   DELETE FROM schema_migrations WHERE name='096_subscription_dates.sql';

ALTER TABLE merchant_subscriptions
 ADD COLUMN grace_ends_at timestamptz,
 ADD COLUMN pending_billing_period text CHECK (pending_billing_period IN ('monthly','annual')),
 ADD COLUMN pending_billing_at timestamptz,
 ADD CONSTRAINT merchant_subscriptions_pending_billing CHECK ((pending_billing_period IS NULL)=(pending_billing_at IS NULL));
UPDATE merchant_subscriptions SET grace_ends_at=past_due_since+interval '7 days'
WHERE status='past_due' AND past_due_since IS NOT NULL AND current_period_end IS NOT NULL;

CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

-- ------------------------------------------------------------------ what the next period costs
-- The plan, billing period and menu that will be running once what the shop has now is over. A price
-- the shop already has is kept; a waiting change is priced from the list. A year is paid as 10 months
-- (annualPaidMonths), for the add-ons too.
CREATE FUNCTION next_period_quote(mid uuid,OUT plan_id uuid,OUT billing_period text,OUT amount_minor integer,OUT duration_days integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s merchant_subscriptions; base integer; extras integer; included text; wanted text; menu_waits boolean;
BEGIN
 SELECT * INTO s FROM merchant_subscriptions x WHERE x.merchant_id=mid;
 IF NOT FOUND THEN RETURN; END IF;
 plan_id:=coalesce(s.pending_plan_id,s.plan_id);
 billing_period:=coalesce(s.pending_billing_period,s.billing_period);
 IF plan_id<>s.plan_id OR billing_period<>s.billing_period THEN
  SELECT p.amount_minor INTO base FROM plan_prices p
  WHERE p.plan_id=next_period_quote.plan_id AND p.currency=s.currency AND p.billing_period=next_period_quote.billing_period AND p.is_active;
 END IF;
 menu_waits:=s.pending_menu IS NOT NULL AND s.pending_menu_plan_id=plan_id;
 SELECT coalesce(sum(a.quantity*a.unit_amount_minor),0) INTO extras FROM subscription_addons a
 WHERE a.merchant_id=mid AND NOT (menu_waits AND a.key IN ('menu_display','menu_orders'))
  AND (plan_id=s.plan_id OR EXISTS (SELECT 1 FROM plan_addons x
       WHERE x.plan_id=next_period_quote.plan_id AND x.key=a.key AND x.currency=s.currency AND x.is_active));
 IF menu_waits THEN
  SELECT enum_value INTO included FROM plan_entitlements e WHERE e.plan_id=next_period_quote.plan_id AND e.key='digital_menu';
  wanted:=CASE WHEN s.pending_menu='orders' AND coalesce(included,'none')<>'orders' THEN 'menu_orders'
               WHEN s.pending_menu='display' AND coalesce(included,'none')='none' THEN 'menu_display' END;
  extras:=extras+coalesce((SELECT x.unit_amount_minor FROM plan_addons x
   WHERE x.plan_id=next_period_quote.plan_id AND x.key=wanted AND x.currency=s.currency AND x.is_active),0);
 END IF;
 amount_minor:=coalesce(base,s.price_minor)+extras*CASE billing_period WHEN 'annual' THEN 10 ELSE 1 END;
 duration_days:=CASE billing_period WHEN 'annual' THEN 365 ELSE 30 END;
END $$;
REVOKE ALL ON FUNCTION next_period_quote(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION next_period_quote(uuid) TO nuqta_runtime;

CREATE OR REPLACE FUNCTION start_subscription_renewal(merchant_arg uuid,recipient_arg text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d merchant_onboarding_drafts; s merchant_subscriptions; q record; open_order merchant_onboarding_orders; open_id uuid;
BEGIN
 SELECT * INTO d FROM merchant_onboarding_drafts
 WHERE merchant_id=merchant_arg AND owner_id=app_user() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND'; END IF;
 IF NOT EXISTS (SELECT 1 FROM merchants WHERE id=merchant_arg AND status='active') THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_BLOCKED';
 END IF;
 SELECT * INTO s FROM merchant_subscriptions WHERE merchant_id=merchant_arg FOR UPDATE;
 SELECT * INTO q FROM next_period_quote(merchant_arg);
 SELECT * INTO open_order FROM merchant_onboarding_orders
 WHERE draft_id=d.id AND purpose='renewal' AND receipt_key IS NULL AND rejected_at IS NULL
 ORDER BY created_at DESC LIMIT 1;
 IF open_order.id IS NOT NULL THEN
  IF open_order.plan_id=q.plan_id AND open_order.amount_minor=q.amount_minor AND open_order.duration_days=q.duration_days THEN
   RETURN open_order.id;
  END IF;
  -- Nothing was sent for it yet, and the shop's next period is no longer what it asks for.
  DELETE FROM merchant_onboarding_orders WHERE id=open_order.id;
 END IF;
 IF EXISTS (SELECT 1 FROM merchant_onboarding_orders WHERE draft_id=d.id AND confirmed_at IS NULL
            AND receipt_key IS NOT NULL AND rejected_at IS NULL) THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_BLOCKED';
 END IF;
 IF s.merchant_id IS NULL OR (s.current_period_end IS NULL AND s.trial_ends_at IS NULL) OR s.price_minor<=0 OR s.currency<>'EGP' THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_BLOCKED';
 END IF;
 IF s.current_period_end IS NOT NULL AND s.current_period_end>clock_timestamp()+interval '7 days' THEN
  RAISE EXCEPTION 'NQ:ONBOARDING_RENEWAL_TOO_EARLY';
 END IF;
 INSERT INTO merchant_onboarding_orders(draft_id,plan_id,amount_minor,currency,duration_days,recipient_account,purpose)
 VALUES(d.id,q.plan_id,q.amount_minor,'EGP',q.duration_days,recipient_arg,'renewal')
 RETURNING id INTO open_id;
 RETURN open_id;
END $$;

-- ------------------------------------------------------------------ changes that wait for their date
SELECT pg_temp.patch_function('change_merchant_plan(uuid,text,text,text,text)',
 $o$DECLARE s merchant_subscriptions; p plans; price integer; result jsonb:='{}';$o$,
 $n$DECLARE s merchant_subscriptions; p plans; price integer; result jsonb:='{}'; ends timestamptz;$n$);
SELECT pg_temp.patch_function('change_merchant_plan(uuid,text,text,text,text)',
 $o$  IF s.current_period_end IS NULL OR s.current_period_end<=clock_timestamp() THEN RAISE EXCEPTION 'NQ:NO_BILLING_PERIOD'; END IF;
  IF p.id=s.plan_id THEN
   UPDATE merchant_subscriptions SET pending_plan_id=NULL,pending_effective_at=NULL,revision=revision+1,updated_at=clock_timestamp() WHERE merchant_id=mid;
  ELSE
   UPDATE merchant_subscriptions SET pending_plan_id=p.id,pending_effective_at=s.current_period_end,revision=revision+1,updated_at=clock_timestamp() WHERE merchant_id=mid;
  END IF;$o$,
 $n$  -- What the shop has until: its paid period, or the free trial.
  ends:=coalesce(s.current_period_end,CASE WHEN s.status='trialing' THEN s.trial_ends_at END);
  IF ends IS NULL OR ends<=clock_timestamp() THEN RAISE EXCEPTION 'NQ:NO_BILLING_PERIOD'; END IF;
  -- Asking for what the shop already has takes back a waiting change.
  UPDATE merchant_subscriptions SET
   pending_plan_id=CASE WHEN p.id<>s.plan_id THEN p.id END,pending_effective_at=CASE WHEN p.id<>s.plan_id THEN ends END,
   pending_billing_period=CASE WHEN period<>s.billing_period THEN period END,pending_billing_at=CASE WHEN period<>s.billing_period THEN ends END,
   revision=revision+1,updated_at=clock_timestamp() WHERE merchant_id=mid;$n$);
SELECT pg_temp.patch_function('change_merchant_plan(uuid,text,text,text,text)',
 $o$price_minor=price,pending_plan_id=NULL,pending_effective_at=NULL,$o$,
 $n$price_minor=price,pending_plan_id=NULL,pending_effective_at=NULL,pending_billing_period=NULL,pending_billing_at=NULL,$n$);
SELECT pg_temp.patch_function('change_merchant_plan(uuid,text,text,text,text)',
 $o$WHEN effective='period_end' THEN s.current_period_end END$o$,$n$WHEN effective='period_end' THEN ends END$n$);

SELECT pg_temp.patch_function('advance_subscription_states()',
 $o$WHERE pending_effective_at<=now_at FOR UPDATE$o$,$n$WHERE pending_effective_at<=now_at OR pending_billing_at<=now_at FOR UPDATE$n$);
SELECT pg_temp.patch_function('advance_subscription_states()',
 $o$WHERE id=s.pending_plan_id;$o$,$n$WHERE id=coalesce(s.pending_plan_id,s.plan_id);$n$);
SELECT pg_temp.patch_function('advance_subscription_states()',
 $o$AND billing_period=s.billing_period AND is_active;$o$,$n$AND billing_period=coalesce(s.pending_billing_period,s.billing_period) AND is_active;$n$);
SELECT pg_temp.patch_function('advance_subscription_states()',
 $o$pending_plan_id=NULL,pending_effective_at=NULL,$o$,
 $n$billing_period=coalesce(pending_billing_period,billing_period),
   pending_plan_id=NULL,pending_effective_at=NULL,pending_billing_period=NULL,pending_billing_at=NULL,$n$);
SELECT pg_temp.patch_function('advance_subscription_states()',
 $o$jsonb_build_object('plan',(SELECT key FROM plans WHERE id=s.plan_id)),
   jsonb_build_object('plan',pending.key)||enforce_plan_limits(s.merchant_id),'Scheduled downgrade reached its date');$o$,
 $n$jsonb_build_object('plan',(SELECT key FROM plans WHERE id=s.plan_id),'billingPeriod',s.billing_period),
   jsonb_build_object('plan',pending.key,'billingPeriod',coalesce(s.pending_billing_period,s.billing_period))||enforce_plan_limits(s.merchant_id),
   'Scheduled plan change reached its date');$n$);
-- Two days to pay after a paid month, or the date already promised.
SELECT pg_temp.patch_function('advance_subscription_states()',
 $o$past_due_since<=now_at-interval '7 days')$o$,
 $n$greatest(past_due_since+interval '2 days',grace_ends_at)<=now_at)$n$);

-- ------------------------------------------------------------------ the emails
SELECT pg_temp.patch_function('queue_subscription_notices()',
 $o$trial_ends_at BETWEEN now_at AND now_at+interval '3 days'$o$,$n$trial_ends_at BETWEEN now_at AND now_at+interval '2 days'$n$);
SELECT pg_temp.patch_function('queue_subscription_notices()',
 $o$coalesce(current_period_end,trial_ends_at) AS at$o$,
 $n$coalesce(current_period_end,trial_ends_at) AS at,greatest(past_due_since+interval '2 days',grace_ends_at) AS pay_by$n$);
SELECT pg_temp.patch_function('queue_subscription_notices()',
 $o$'stage',stage,'date',at)$o$,$n$'stage',stage,'date',at,'payBy',pay_by)$n$);
