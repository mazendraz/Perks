-- What a changed or cancelled plan leaves behind (follows 096 and 097).
--
--  * Asking again for a change that is already waiting keeps its date. An early renewal moves the end of
--    the paid period forward, and the change moved with it: the shop kept the bigger plan for a month it
--    had paid for at the smaller plan's price.
--  * A menu waiting for a plan that is no longer the one asked for is dropped at once. It was dropped only
--    on its date, and until then "My plan" said the menu was about to shrink.
--  * A shop that is set to end with its period is not asked to pay before the last day.
--
-- Functions only; no table, column or row is changed. The previous release runs on this schema. To remove
-- it, swap each "new" text below for its "old" text, then
--   DELETE FROM schema_migrations WHERE name='098_plan_change_leftovers.sql';

CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

SELECT pg_temp.patch_function('change_merchant_plan(uuid,text,text,text,text)',
 $o$pending_effective_at=CASE WHEN p.id<>s.plan_id THEN ends END,$o$,
 $n$pending_effective_at=CASE WHEN p.id<>s.plan_id THEN CASE WHEN s.pending_plan_id=p.id THEN s.pending_effective_at ELSE ends END END,$n$);
SELECT pg_temp.patch_function('change_merchant_plan(uuid,text,text,text,text)',
 $o$pending_billing_at=CASE WHEN period<>s.billing_period THEN ends END,
   revision=revision+1,updated_at=clock_timestamp() WHERE merchant_id=mid;$o$,
 $n$pending_billing_at=CASE WHEN period<>s.billing_period THEN CASE WHEN s.pending_billing_period=period THEN s.pending_billing_at ELSE ends END END,
   revision=revision+1,updated_at=clock_timestamp() WHERE merchant_id=mid
  RETURNING coalesce(pending_effective_at,pending_billing_at,ends) INTO ends;$n$);
SELECT pg_temp.patch_function('change_merchant_plan(uuid,text,text,text,text)',
 $o$ INSERT INTO subscription_events(merchant_id,actor_id,event_type,before,after,reason)$o$,
 $n$ UPDATE merchant_subscriptions SET pending_menu=NULL,pending_menu_at=NULL,pending_menu_plan_id=NULL
 WHERE merchant_id=mid AND pending_menu_plan_id<>p.id;
 INSERT INTO subscription_events(merchant_id,actor_id,event_type,before,after,reason)$n$);

SELECT pg_temp.patch_function('subscription_alert(uuid)',
 $o$WHEN s.status='active' AND s.current_period_end<=$o$,
 $n$WHEN s.status='active' AND NOT s.cancel_at_period_end AND s.current_period_end<=$n$);
