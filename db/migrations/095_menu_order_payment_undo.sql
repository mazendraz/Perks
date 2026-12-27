-- Undoing a menu order's payment takes back the stamp that payment gave, in one step.
--
-- Until now a payment recorded by mistake could be undone only while the order had no stamp. The stamp
-- is added by the customer's phone within seconds, so the cashier's own mistake became permanent.
--
--  * undo_menu_order_payment(): clears the payment and, when the order gave a stamp, takes that stamp
--    (and an unused reward it completed) off the card with the same function the team already uses for
--    automatic stamps. Refused when the stamp counted toward a reward the customer already received.
--  * revoke_auto_stamp(): also accepts an order's stamp, only once no order holds it any more, so the
--    team's usual "revoke" can never take the stamp and leave the order paid.
--  * collection_eligibility(): a stamp taken back this way no longer counts for the shop's limits, so the
--    same order paid again can earn its one stamp.
--
-- Additive: no table, column or row is changed. Functions only.
--
-- Going back (after a backup). The previous release runs unchanged on this schema, so deploying it is
-- enough. To remove it too:
--   1. DROP FUNCTION undo_menu_order_payment(uuid,uuid);
--   2. in revoke_auto_stamp(uuid,uuid,text) and collection_eligibility(uuid,integer) swap each "new" text
--      below for its "old" text;
--   3. DELETE FROM schema_migrations WHERE name='095_menu_order_payment_undo.sql';

CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

SELECT pg_temp.patch_function('revoke_auto_stamp(uuid,uuid,text)',
 $o$IF t.type<>'award' OR t.source NOT IN ('auto','welcome') THEN$o$,
 $n$IF t.type<>'award' OR NOT (t.source IN ('auto','welcome')
   OR (t.source='order' AND NOT EXISTS(SELECT 1 FROM menu_orders o WHERE o.stamp_transaction_id=t.id))) THEN$n$);
-- An order's stamp follows its order, which can be undone only while it is open.
SELECT pg_temp.patch_function('revoke_auto_stamp(uuid,uuid,text)',
 $o$IF clock_timestamp()>t.at+(CASE$o$,
 $n$IF t.source<>'order' AND clock_timestamp()>t.at+(CASE$n$);

SELECT pg_temp.patch_function('collection_eligibility(uuid,integer)',
 $o$source IN ('scan','request','auto','order') AND at>=since;$o$,
 $n$source IN ('scan','request','auto','order') AND at>=since
   AND NOT (source='order' AND EXISTS(SELECT 1 FROM correction_requests c WHERE c.original_transaction_id=loyalty_transactions.id AND c.kind='revoke' AND c.status='applied'));$n$);

-- Called by the API after it checked the staff member, their branch and that the order is still open.
CREATE FUNCTION undo_menu_order_payment(order_arg uuid,operation_arg uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o menu_orders; stamp uuid; result jsonb;
BEGIN
 SELECT * INTO o FROM menu_orders WHERE id=order_arg FOR UPDATE;
 IF NOT FOUND OR NOT tenant_access(o.merchant_id) OR NOT (o.branch_id IS NULL OR branch_access(o.merchant_id,o.branch_id)) THEN
  RAISE EXCEPTION 'NQ:NOT_FOUND';
 END IF;
 IF o.status NOT IN ('new','accepted','ready') THEN RAISE EXCEPTION 'NQ:MENU_ORDER_PAYMENT_FINAL';END IF;
 stamp:=o.stamp_transaction_id;
 UPDATE menu_orders SET paid_at=NULL,paid_by=NULL,stamp_transaction_id=NULL,updated_at=now() WHERE id=o.id;
 IF stamp IS NULL THEN RETURN '{}'::jsonb;END IF;
 BEGIN
  result:=revoke_auto_stamp(stamp,operation_arg,'Menu order payment undone');
 EXCEPTION WHEN raise_exception THEN
  -- Already off the card (a correction or a reset): only the payment is left to clear.
  IF SQLERRM IN ('NQ:ALREADY_REVERSED','NQ:CARD_RESET_SINCE') THEN RETURN '{}'::jsonb;END IF;
  IF SQLERRM IN ('NQ:REWARD_ALREADY_REDEEMED','NQ:BALANCE_TOO_LOW') THEN RAISE EXCEPTION 'NQ:MENU_ORDER_STAMP_USED';END IF;
  RAISE;
 END;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION undo_menu_order_payment(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION undo_menu_order_payment(uuid,uuid) TO nuqta_runtime;
