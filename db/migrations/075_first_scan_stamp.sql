-- Product decision (2026-11-30): a customer's first scan at a shop gives the first stamp straight
-- away, even where the shop asks the cashier to approve stamps. Every later scan at such a shop
-- still goes to the cashier. "First" means the card has never earned a stamp from a visit (a scan,
-- an approved request or an automatic stamp); welcome stamps do not count as a visit. The stamp is
-- an ordinary automatic one: same limits, location check, block list, hourly branch cap, push to
-- the staff phones, and the staff can revoke it like any automatic stamp.
CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

CREATE FUNCTION card_never_stamped(member_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT NOT EXISTS(SELECT 1 FROM loyalty_transactions WHERE membership_id=member_arg AND type='award' AND source IN ('scan','request','auto'))
$$;
REVOKE ALL ON FUNCTION card_never_stamped(uuid) FROM PUBLIC;

-- The cashier-mode refusal moves under the card lock, so two parallel first scans cannot both pass.
SELECT pg_temp.patch_function('collect_stamp_automatically(uuid,uuid,uuid)',
 'IF s.require_cashier THEN RAISE EXCEPTION ''NQ:CASHIER_REQUIRED'';END IF;',
 '');
SELECT pg_temp.patch_function('collect_stamp_automatically(uuid,uuid,uuid)',
 'PERFORM 1 FROM loyalty_accounts WHERE membership_id=ms.id FOR UPDATE;',
 'PERFORM 1 FROM loyalty_accounts WHERE membership_id=ms.id FOR UPDATE;
 IF s.require_cashier AND NOT card_never_stamped(ms.id) THEN RAISE EXCEPTION ''NQ:CASHIER_REQUIRED'';END IF;');

-- The API reads it to choose between a stamp now and a request for the cashier.
SELECT pg_temp.patch_function('collection_context(uuid,uuid)',
 '''autoBlocked'',ms.auto_collect_blocked_at IS NOT NULL,',
 '''autoBlocked'',ms.auto_collect_blocked_at IS NOT NULL,''firstVisit'',card_never_stamped(ms.id),');
