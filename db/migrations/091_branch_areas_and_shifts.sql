-- Branch areas set by the shop owner, requests only from inside them, cashier shifts, and the
-- "you are nearby" line on saved Wallet cards.

-- 1. The owner puts their own branches on the map (before: the platform team only), and may keep a
-- branch off customers' lock screens.
ALTER TABLE branches ADD COLUMN nearby_alert boolean NOT NULL DEFAULT true;
CREATE OR REPLACE FUNCTION set_branch_position(mid uuid,bid uuid,lat double precision,lng double precision,radius integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT is_platform_admin() AND NOT merchant_owner(mid) THEN RAISE EXCEPTION 'NQ:FORBIDDEN';END IF;
 UPDATE branches SET latitude=lat,longitude=lng,geofence_radius_m=radius WHERE merchant_id=mid AND id=bid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NQ:NOT_FOUND';END IF;
 -- Location cannot stay required while an active branch has no position to compare with.
 IF lat IS NULL AND EXISTS(SELECT 1 FROM stamp_collection_settings WHERE merchant_id=mid AND require_location) THEN RAISE EXCEPTION 'NQ:BRANCH_POSITION_REQUIRED';END IF;
 INSERT INTO audit_events(actor_id,merchant_id,action,target_id,detail) VALUES(app_user(),mid,'branch.position.update',bid,jsonb_build_object('set',lat IS NOT NULL,'radius',radius));
END $$;

-- 2. The open branches of a customer's card with their areas. Read by the API only: the customer's
-- phone is told which branch it is in, never where the areas are.
CREATE FUNCTION member_branch_areas(member_arg uuid) RETURNS TABLE(id uuid,latitude double precision,longitude double precision,radius integer,max_accuracy integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT b.id,b.latitude,b.longitude,b.geofence_radius_m,coalesce(s.max_accuracy_m,100)
 FROM memberships ms JOIN branches b ON b.merchant_id=ms.merchant_id AND b.status='active'
 LEFT JOIN stamp_collection_settings s ON s.merchant_id=ms.merchant_id
 WHERE ms.id=member_arg AND ms.user_id=app_user() AND ms.status='active' AND customer_scope_ok(ms.merchant_id)
 ORDER BY b.name,b.id
$$;
REVOKE ALL ON FUNCTION member_branch_areas(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION member_branch_areas(uuid) TO nuqta_runtime;

-- 3. Cashier shifts. One row: a branch, some weekdays (0 = Sunday) and a time range in the shop's
-- time zone; a range that ends at or before its start runs past midnight. A cashier with no rows
-- works any time, as before.
CREATE TABLE staff_shifts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),merchant_id uuid NOT NULL,staff_id uuid NOT NULL,branch_id uuid NOT NULL,
 days smallint[] NOT NULL CHECK(cardinality(days) BETWEEN 1 AND 7 AND days<@ARRAY[0,1,2,3,4,5,6]::smallint[]),
 starts_at time NOT NULL,ends_at time NOT NULL CHECK(ends_at<>starts_at),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(merchant_id,staff_id) REFERENCES staff_memberships(merchant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(merchant_id,branch_id) REFERENCES branches(merchant_id,id) ON DELETE CASCADE
);
CREATE INDEX staff_shifts_staff ON staff_shifts(staff_id);
ALTER TABLE staff_shifts ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_shifts_read ON staff_shifts FOR SELECT USING(tenant_access(merchant_id));
CREATE POLICY staff_shifts_write ON staff_shifts USING(is_platform_admin() OR merchant_owner(merchant_id)) WITH CHECK(is_platform_admin() OR merchant_owner(merchant_id));
GRANT SELECT,INSERT,DELETE ON staff_shifts TO nuqta_runtime;

-- Every shift of one person from yesterday to a week ahead, as real times.
CREATE FUNCTION staff_shift_times(staff_arg uuid) RETURNS TABLE(branch_id uuid,starts timestamptz,ends timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT sh.branch_id,(d.day+sh.starts_at) AT TIME ZONE m.timezone,
  (d.day+CASE WHEN sh.ends_at<=sh.starts_at THEN 1 ELSE 0 END+sh.ends_at) AT TIME ZONE m.timezone
 FROM staff_shifts sh JOIN merchants m ON m.id=sh.merchant_id
 CROSS JOIN LATERAL(SELECT (clock_timestamp() AT TIME ZONE m.timezone)::date+n AS day FROM generate_series(-1,7) n) d
 WHERE sh.staff_id=staff_arg AND extract(dow FROM d.day)::smallint=ANY(sh.days)
$$;
REVOKE ALL ON FUNCTION staff_shift_times(uuid) FROM PUBLIC;

-- May this person serve this branch now? Only cashiers have shifts. No branch: any shift running now.
-- `grace` widens the shift on both sides, to finish a customer who arrived in its last minutes.
CREATE FUNCTION staff_on_shift(staff_arg uuid,branch_arg uuid,grace interval) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT s.role<>'cashier' FROM staff_memberships s WHERE s.id=staff_arg),false)
  OR NOT EXISTS(SELECT 1 FROM staff_shifts WHERE staff_id=staff_arg)
  OR EXISTS(SELECT 1 FROM staff_shift_times(staff_arg) t WHERE (branch_arg IS NULL OR t.branch_id=branch_arg)
   AND clock_timestamp()>=t.starts-grace AND clock_timestamp()<t.ends+grace)
$$;
REVOKE ALL ON FUNCTION staff_on_shift(uuid,uuid,interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staff_on_shift(uuid,uuid,interval) TO nuqta_runtime,nuqta_worker;

-- What the signed-in person's own cashier screen needs: where they are on shift, or when they are next.
CREATE FUNCTION my_shift(mid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object(
  'restricted',s.role='cashier' AND EXISTS(SELECT 1 FROM staff_shifts WHERE staff_id=s.id),
  'current',coalesce((SELECT jsonb_agg(jsonb_build_object('branchId',t.branch_id,'endsAt',t.ends) ORDER BY t.ends DESC)
   FROM staff_shift_times(s.id) t WHERE clock_timestamp()>=t.starts AND clock_timestamp()<t.ends),'[]'::jsonb),
  'next',(SELECT jsonb_build_object('branchId',t.branch_id,'branchName',b.name,'startsAt',t.starts)
   FROM staff_shift_times(s.id) t JOIN branches b ON b.id=t.branch_id WHERE t.starts>clock_timestamp() ORDER BY t.starts LIMIT 1))
 FROM staff_memberships s WHERE s.merchant_id=mid AND s.user_id=app_user() AND s.status='active'
$$;
REVOKE ALL ON FUNCTION my_shift(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION my_shift(uuid) TO nuqta_runtime;

-- For lists that are not asked for branch by branch: a branch of mine that I serve now.
CREATE FUNCTION branch_on_duty(mid uuid,bid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT (bid IS NULL OR branch_access(mid,bid))
  AND coalesce((SELECT staff_on_shift(s.id,bid,interval '15 minutes') FROM staff_memberships s WHERE s.merchant_id=mid AND s.user_id=app_user()),true)
$$;
REVOKE ALL ON FUNCTION branch_on_duty(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION branch_on_duty(uuid,uuid) TO nuqta_runtime;

-- 4. Edits of existing functions: each replaced text must be found exactly once, or the migration stops.
CREATE FUNCTION pg_temp.patch_091(sig text,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text:=pg_get_functiondef(sig::regprocedure);
BEGIN
 IF (length(def)-length(replace(def,old_text,'')))/length(old_text)<>1 THEN
  RAISE EXCEPTION '%: expected exactly one "%"',sig,old_text;
 END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;
-- Phones ring for the branch's cashiers who are on shift now (owners and managers as before).
SELECT pg_temp.patch_091('push_targets_for_scan(text,uuid)','AND g.branch_id=src.branch_id',
 'AND g.branch_id=src.branch_id AND staff_on_shift(s.id,src.branch_id,interval ''0'')');
SELECT pg_temp.patch_091('push_targets_for_reward(text,uuid)','AND g.branch_id=src.branch_id',
 'AND g.branch_id=src.branch_id AND staff_on_shift(s.id,src.branch_id,interval ''0'')');
SELECT pg_temp.patch_091('push_targets_for_redeem_request(uuid)','AND sg.branch_id=b.id',
 'AND sg.branch_id=b.id AND staff_on_shift(s.id,b.id,interval ''0'')');
SELECT pg_temp.patch_091('push_targets_for_menu_order(uuid)','WHERE o.id = order_arg',
 'WHERE staff_on_shift(s.id, o.branch_id, interval ''0'') AND o.id = order_arg');
-- The customer's page asks for the phone's position only at a shop that uses it.
SELECT pg_temp.patch_091('public_merchant_details(text)','''address'',b.address)',
 '''address'',b.address,''located'',b.latitude IS NOT NULL)');

-- 5. Saved Wallet cards carry the branches, so the phone itself shows the card when its owner passes
-- by. Perks never learns that it did. Wallet takes ten places. The key is absent for shops without
-- positions, so their saved cards are not re-sent.
CREATE FUNCTION wallet_branch_places(mid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_agg(jsonb_build_object('name',b.name,'latitude',b.latitude,'longitude',b.longitude) ORDER BY b.name,b.id)
 FROM (SELECT * FROM branches WHERE merchant_id=mid AND status='active' AND latitude IS NOT NULL AND nearby_alert ORDER BY name,id LIMIT 10) b
$$;
REVOKE ALL ON FUNCTION wallet_branch_places(uuid) FROM PUBLIC;
CREATE OR REPLACE FUNCTION wallet_card_base_json(member_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT c || jsonb_build_object('logo_mark_position',m.logo_mark_position,'logo_mark_bleed',m.logo_mark_bleed)
  || CASE WHEN p.places IS NOT NULL THEN jsonb_build_object('places',p.places) ELSE '{}'::jsonb END
 FROM wallet_card_core_json(member_arg) c JOIN merchants m ON m.id=(c->>'merchant_id')::uuid
 LEFT JOIN LATERAL(SELECT wallet_branch_places(m.id) AS places WHERE (c->>'active')::boolean AND m.status IN ('active','trial')) p ON true
$$;
