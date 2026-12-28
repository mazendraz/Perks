-- What the first screen of the dashboard and of the till says about the subscription.
-- The same moments as the emails (queue_subscription_notices), for everyone who works in the shop:
-- a stage and its dates only, never a plan or a price. The API checks the caller's grant first.
--
-- Adds one function and changes no data. To roll back: go back to the previous release, then
--   DROP FUNCTION subscription_alert(uuid);
--   DELETE FROM schema_migrations WHERE name='097_subscription_alert.sql';

CREATE FUNCTION subscription_alert(mid uuid,OUT stage text,OUT ends_at timestamptz,OUT pay_by timestamptz,OUT in_review boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s merchant_subscriptions; now_at timestamptz:=clock_timestamp(); self_serve boolean;
BEGIN
 SELECT x.* INTO s FROM merchant_subscriptions x JOIN merchants m ON m.id=x.merchant_id AND m.status='active' WHERE x.merchant_id=mid;
 IF NOT FOUND THEN RETURN; END IF;
 self_serve:=EXISTS (SELECT 1 FROM merchant_onboarding_drafts d WHERE d.merchant_id=mid);
 in_review:=EXISTS (SELECT 1 FROM merchant_onboarding_orders o JOIN merchant_onboarding_drafts d ON d.id=o.draft_id
  WHERE d.merchant_id=mid AND o.receipt_key IS NOT NULL AND o.confirmed_at IS NULL AND o.rejected_at IS NULL);
 ends_at:=coalesce(s.current_period_end,s.trial_ends_at);
 stage:=CASE
  WHEN s.status='cancelled' THEN 'cancelled'
  WHEN NOT merchant_service_open(mid) THEN CASE WHEN s.current_period_end IS NULL THEN 'trial_ended' ELSE 'stopped' END
  -- A payment in review already answers the reminder.
  WHEN in_review THEN NULL
  WHEN s.status='trialing' AND s.trial_ends_at<=now_at+interval '2 days' THEN 'trial_ending'
  WHEN s.status='active' AND s.current_period_end<=now_at+interval '5 days' THEN 'period_ending'
  WHEN s.status='past_due' THEN 'period_ended'
  WHEN s.status='grace' THEN 'grace' END;
 -- Only a self-service shop stops by itself; the others are followed up by us.
 IF stage='period_ended' AND self_serve THEN
  pay_by:=greatest(s.past_due_since+interval '2 days',s.grace_ends_at);
 END IF;
END $$;
REVOKE ALL ON FUNCTION subscription_alert(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION subscription_alert(uuid) TO nuqta_runtime;
