-- Fixes from the 22 Dec 2026 end-to-end review.
--  * Payments: a paid month is added when the Perks team verifies the transfer, never when a file is
--    uploaded. During the review an owner in good standing keeps running for 48 hours. A rejected
--    payment never closes a shop inside its trial or paid month, the same transfer can be sent again
--    for the same shop, and an admin can take a rejection back.
--  * Unpaid self-service shops stop by themselves: new stamps and new menu orders close when a trial
--    ends unpaid, and seven days after a paid month ends. The menu itself stays readable, and cards,
--    stamps and earned rewards are kept. Shops the Perks team bills by hand are not touched.
--  * Sign-up by phone number and password; the email is optional and never blocks the start.
--  * Menu orders: customers cancel an untouched order, a rejection carries a reason, the shop gives a
--    ready time, a payment tapped by mistake is undone, a branch pauses orders or keeps hours, and the
--    cashier marks an item sold out.
-- Additive for the running release: new columns and functions, and rules that only refuse more.

CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

-- ---------------------------------------------------------------- payments

-- An owner with a rejected transfer that was never put right has no head start while in review.
CREATE FUNCTION payment_review_protects(mid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS (
  SELECT 1 FROM merchant_onboarding_orders o JOIN merchant_onboarding_drafts d ON d.id=o.draft_id
  WHERE d.merchant_id=mid AND o.receipt_key IS NOT NULL AND o.confirmed_at IS NULL AND o.rejected_at IS NULL
    AND o.receipt_submitted_at>clock_timestamp()-interval '48 hours'
    AND NOT EXISTS (SELECT 1 FROM merchant_onboarding_orders r
      WHERE r.draft_id=o.draft_id AND r.rejected_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM merchant_onboarding_orders c
          WHERE c.draft_id=r.draft_id AND c.confirmed_at IS NOT NULL AND c.created_at>r.created_at)))
$$;
REVOKE ALL ON FUNCTION payment_review_protects(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION payment_review_protects(uuid) TO nuqta_runtime;

-- May this shop take new stamps and new menu orders, as far as its subscription goes?
CREATE FUNCTION merchant_service_open(mid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT s.status<>'cancelled' AND NOT (
    EXISTS (SELECT 1 FROM merchant_onboarding_drafts d WHERE d.merchant_id=mid)
    AND (s.status='grace' OR (s.status='past_due' AND s.current_period_end IS NULL AND s.trial_ends_at IS NOT NULL))
    AND NOT payment_review_protects(mid))
  FROM merchant_subscriptions s WHERE s.merchant_id=mid),true)
$$;
REVOKE ALL ON FUNCTION merchant_service_open(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION merchant_service_open(uuid) TO nuqta_runtime;

CREATE OR REPLACE FUNCTION merchant_earning_allowed(mid uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT NOT e.earning_paused FROM feature_entitlements e WHERE e.merchant_id=mid),false)
  AND merchant_service_open(mid)
$$;

-- The paid month: added once, when the transfer is verified, after whatever the shop already has.
CREATE OR REPLACE FUNCTION activate_onboarding_renewal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d merchant_onboarding_drafts; s merchant_subscriptions; starts timestamptz; ends timestamptz;
BEGIN
 -- A renewal sent before this migration already added its month on upload.
 IF NEW.period_end IS NOT NULL THEN RETURN NULL; END IF;
 SELECT * INTO d FROM merchant_onboarding_drafts WHERE id=NEW.draft_id;
 IF d.merchant_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO s FROM merchant_subscriptions WHERE merchant_id=d.merchant_id FOR UPDATE;
 starts:=greatest(coalesce(s.current_period_end,s.trial_ends_at,clock_timestamp()),clock_timestamp());
 ends:=starts+make_interval(days=>NEW.duration_days);
 UPDATE merchant_onboarding_orders SET period_start=starts,period_end=ends WHERE id=NEW.id;
 UPDATE merchant_subscriptions SET
   status=CASE WHEN status IN ('past_due','grace','trialing') THEN 'active' ELSE status END,
   past_due_since=CASE WHEN status IN ('past_due','grace','trialing') THEN NULL ELSE past_due_since END,
   current_period_start=CASE WHEN current_period_end IS NULL OR current_period_end<=clock_timestamp() THEN starts ELSE current_period_start END,
   current_period_end=ends,revision=revision+1,updated_at=clock_timestamp()
 WHERE merchant_id=d.merchant_id;
 UPDATE feature_entitlements SET expires_at=greatest(expires_at,ends),revision=revision+1
 WHERE merchant_id=d.merchant_id;
 INSERT INTO subscription_events(merchant_id,actor_id,event_type,before,after,reason)
 VALUES(d.merchant_id,NEW.confirmed_by,'subscription.renewal_verified',
  jsonb_build_object('currentPeriodEnd',s.current_period_end),
  jsonb_build_object('currentPeriodEnd',ends,'orderId',NEW.id),'Self-service InstaPay payment verified');
 UPDATE merchant_onboarding_drafts SET published_order_id=NEW.id WHERE id=d.id;
 RETURN NULL;
END $$;
DROP TRIGGER onboarding_renewal_activation ON merchant_onboarding_orders;
CREATE TRIGGER onboarding_renewal_activation AFTER UPDATE OF confirmed_at ON merchant_onboarding_orders
 FOR EACH ROW WHEN (NEW.purpose='renewal' AND OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL)
 EXECUTE FUNCTION activate_onboarding_renewal();

-- Only a shop that went live on the rejected transfer itself (before this migration) is paused.
-- A rejected month payment takes back the month its upload added, if it did, and nothing else.
CREATE OR REPLACE FUNCTION suspend_rejected_onboarding_merchant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE suspended_revision integer; mid uuid; now_at timestamptz:=clock_timestamp();
BEGIN
 IF NEW.purpose='renewal' THEN
  IF NEW.period_end IS NOT NULL THEN
   SELECT merchant_id INTO mid FROM merchant_onboarding_drafts WHERE id=NEW.draft_id;
   UPDATE merchant_subscriptions SET
     status=CASE WHEN status<>'active' OR NEW.period_start>now_at AND (trial_ends_at IS NULL OR trial_ends_at<=now_at) THEN status
                 WHEN trial_ends_at>now_at THEN 'trialing' ELSE 'past_due' END,
     past_due_since=CASE WHEN status='active' AND NEW.period_start<=now_at AND coalesce(trial_ends_at<=now_at,true)
                      THEN NEW.period_start ELSE past_due_since END,
     current_period_end=CASE WHEN current_period_start<NEW.period_start THEN NEW.period_start END,
     current_period_start=CASE WHEN current_period_start<NEW.period_start THEN current_period_start END,
     revision=revision+1,updated_at=now_at
   WHERE merchant_id=mid AND current_period_end=NEW.period_end;
   UPDATE merchant_onboarding_orders SET period_start=NULL,period_end=NULL WHERE id=NEW.id;
  END IF;
  RETURN NEW;
 END IF;
 UPDATE merchants m SET status='suspended',suspend_reason=NEW.rejection_reason,revision=m.revision+1
 FROM merchant_onboarding_drafts d WHERE d.published_order_id=NEW.id AND d.merchant_id=m.id
 AND m.status<>'suspended' RETURNING m.revision INTO suspended_revision;
 IF suspended_revision IS NOT NULL THEN
  UPDATE merchant_onboarding_orders SET suspended_merchant_revision=suspended_revision WHERE id=NEW.id;
 END IF;
 RETURN NEW;
END $$;

-- After a rejection the owner simply pays again; one payment is in review at a time.
SELECT pg_temp.patch_function('start_subscription_renewal(uuid,text)',
 $o$ IF EXISTS (SELECT 1 FROM merchant_onboarding_orders WHERE draft_id=d.id AND confirmed_at IS NULL
            AND (receipt_key IS NOT NULL OR rejected_at IS NOT NULL))
    OR onboarding_owner_needs_review(d.owner_id) THEN$o$,
 $n$ IF EXISTS (SELECT 1 FROM merchant_onboarding_orders WHERE draft_id=d.id AND confirmed_at IS NULL
            AND receipt_key IS NOT NULL AND rejected_at IS NULL) THEN$n$);

-- One transfer still pays for one shop once, but the same shop may send it again after a rejection
-- (a typo in the number, or money that arrived late).
SELECT pg_temp.patch_function('check_onboarding_transfer_reuse()',
 $o$WHERE o.id<>NEW.id AND ($o$,
 $n$WHERE o.id<>NEW.id
     AND NOT (o.draft_id=NEW.draft_id AND o.rejected_at IS NOT NULL) AND ($n$);

-- A rejection taken back: the transfer returns to the review list and a shop it paused reopens.
CREATE FUNCTION reopen_onboarding_order(order_arg uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o merchant_onboarding_orders; d merchant_onboarding_drafts;
BEGIN
 IF NOT is_platform_admin() THEN RAISE EXCEPTION 'NQ:FORBIDDEN'; END IF;
 SELECT * INTO o FROM merchant_onboarding_orders WHERE id=order_arg FOR UPDATE;
 IF NOT FOUND OR o.rejected_at IS NULL THEN RAISE EXCEPTION 'NQ:REVISION_CONFLICT'; END IF;
 SELECT * INTO d FROM merchant_onboarding_drafts WHERE id=o.draft_id FOR UPDATE;
 -- The owner already answered the rejection with another transfer: review that one instead.
 IF EXISTS (SELECT 1 FROM merchant_onboarding_orders x WHERE x.draft_id=o.draft_id AND x.id<>o.id
            AND x.created_at>o.created_at AND x.receipt_key IS NOT NULL AND x.rejected_at IS NULL) THEN
  RAISE EXCEPTION 'NQ:REVISION_CONFLICT';
 END IF;
 DELETE FROM merchant_onboarding_orders x WHERE x.draft_id=o.draft_id AND x.id<>o.id
  AND x.created_at>o.created_at AND x.receipt_key IS NULL AND x.id IS DISTINCT FROM d.published_order_id;
 UPDATE merchants SET status='active',suspend_reason=NULL,revision=revision+1
 WHERE id=d.merchant_id AND status='suspended' AND revision=o.suspended_merchant_revision;
 UPDATE merchant_onboarding_orders SET rejected_at=NULL,rejected_by=NULL,rejection_reason=NULL,
  suspended_merchant_revision=NULL,receipt_submitted_at=clock_timestamp() WHERE id=o.id;
 INSERT INTO audit_events(actor_id,merchant_id,action,target_id,detail)
 VALUES(app_user(),d.merchant_id,'merchant.onboarding.transfer_reopened',o.id,
  jsonb_build_object('purpose',o.purpose,'reason',o.rejection_reason));
END $$;
REVOKE ALL ON FUNCTION reopen_onboarding_order(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reopen_onboarding_order(uuid) TO nuqta_runtime;

SELECT pg_temp.patch_function('notify_onboarding_order()',
 $o$'suspended',d.merchant_id IS NOT NULL,$o$,
 $n$'suspended',d.merchant_id IS NOT NULL AND NEW.purpose<>'renewal',$n$);
-- A reopened transfer may be rejected again; that is a new message.
SELECT pg_temp.patch_function('notify_onboarding_order()',
 $o$'onboarding-rejected:'||NEW.id,$o$,
 $n$'onboarding-rejected:'||NEW.id||':'||extract(epoch FROM NEW.rejected_at)::bigint,$n$);
SELECT pg_temp.patch_function('audit_onboarding_order()',
 $o$'suspended',d.merchant_id IS NOT NULL));$o$,
 $n$'suspended',d.merchant_id IS NOT NULL AND NEW.purpose<>'renewal'));$n$);

-- Reminders the owner gets by email: three days before the trial ends, when it ended unpaid, five
-- days before a paid month ends, when it ended, and when the shop stopped taking stamps and orders.
ALTER TABLE auth_mail_outbox DROP CONSTRAINT auth_mail_outbox_kind_check;
ALTER TABLE auth_mail_outbox ADD CONSTRAINT auth_mail_outbox_kind_check CHECK (kind IN (
 'password_reset','password_changed','merchant_welcome','email_verification',
 'onboarding_payment_confirmed','onboarding_payment_rejected','onboarding_receipt_submitted',
 'subscription_notice'));
CREATE FUNCTION queue_subscription_notices() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE now_at timestamptz:=clock_timestamp(); queued integer;
BEGIN
 WITH shop AS (
  SELECT m.id,m.name,u.id AS user_id,u.password_version,u.preferred_locale,s.*
  FROM merchant_subscriptions s JOIN merchants m ON m.id=s.merchant_id AND m.status='active'
  JOIN merchant_onboarding_drafts d ON d.merchant_id=m.id
  JOIN users u ON u.id=d.owner_id AND u.status='active' AND u.email IS NOT NULL
  -- A payment in review already answers the reminder.
  WHERE NOT EXISTS (SELECT 1 FROM merchant_onboarding_orders o WHERE o.draft_id=d.id
    AND o.receipt_key IS NOT NULL AND o.confirmed_at IS NULL AND o.rejected_at IS NULL)
 ), due AS (
  SELECT user_id,password_version,preferred_locale,name,id,
   CASE WHEN status='trialing' AND trial_ends_at BETWEEN now_at AND now_at+interval '3 days' THEN 'trial_ending'
    WHEN status='past_due' AND current_period_end IS NULL AND past_due_since>now_at-interval '3 days' THEN 'trial_ended'
    WHEN status='active' AND current_period_end BETWEEN now_at AND now_at+interval '5 days' THEN 'period_ending'
    WHEN status='past_due' AND current_period_end IS NOT NULL AND past_due_since>now_at-interval '3 days' THEN 'period_ended'
    WHEN status='grace' AND current_period_end IS NOT NULL AND past_due_since>now_at-interval '10 days' THEN 'stopped' END AS stage,
   coalesce(current_period_end,trial_ends_at) AS at
  FROM shop)
 INSERT INTO auth_mail_outbox(user_id,kind,credential_version,payload,locale,dedupe_key,expires_at)
 SELECT user_id,'subscription_notice',password_version,
  jsonb_build_object('shopName',name,'stage',stage,'date',at),preferred_locale,
  'subscription-notice:'||id||':'||stage||':'||at::date,now_at+interval '2 days'
 FROM due WHERE stage IS NOT NULL
 ON CONFLICT(dedupe_key) DO NOTHING;
 GET DIAGNOSTICS queued=ROW_COUNT;
 RETURN queued;
END $$;
REVOKE ALL ON FUNCTION queue_subscription_notices() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION queue_subscription_notices() TO nuqta_worker;

-- ---------------------------------------------------------------- sign-up by phone

ALTER TABLE users ADD COLUMN login_phone text UNIQUE CHECK (login_phone ~ '^\+[1-9][0-9]{7,14}$');
-- An owner without an email gets an address under the reserved ".invalid" name, which can never be
-- delivered: every place that expects a staff email keeps working and no mail is ever sent to it.
CREATE FUNCTION deliverable_email(value text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT value IS NOT NULL AND value NOT LIKE '%.invalid'
$$;

CREATE FUNCTION register_merchant_owner(name_arg text,phone_arg text,email_arg text,hash_arg text,locale_arg text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid; version integer; address text:=coalesce(email_arg,ltrim(phone_arg,'+')||'@phone.invalid'); taken text;
BEGIN
 IF EXISTS (SELECT 1 FROM users WHERE login_phone=phone_arg) THEN RETURN jsonb_build_object('conflict','phone'); END IF;
 SELECT id INTO uid FROM users WHERE email=address FOR UPDATE;
 IF FOUND THEN
  -- A sign-up that stopped before choosing a password holds nothing yet: carry on with it.
  IF NOT EXISTS (SELECT 1 FROM users WHERE id=uid AND status='active' AND password_hash IS NULL)
     OR NOT is_onboarding_owner(uid) THEN
   RETURN jsonb_build_object('conflict','email');
  END IF;
  UPDATE users SET display_name=name_arg,login_phone=phone_arg,preferred_locale=locale_arg,password_hash=hash_arg,
   password_version=password_version+1 WHERE id=uid RETURNING password_version INTO version;
  UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=uid AND revoked_at IS NULL;
 ELSE
  INSERT INTO users(email,display_name,login_phone,preferred_locale,password_hash,password_version)
  VALUES(address,name_arg,phone_arg,locale_arg,hash_arg,1) RETURNING id,password_version INTO uid,version;
  INSERT INTO merchant_onboarding_drafts(owner_id) VALUES(uid);
 END IF;
 IF email_arg IS NOT NULL THEN
  INSERT INTO auth_mail_outbox(user_id,kind,credential_version,locale,dedupe_key,expires_at)
  VALUES(uid,'merchant_welcome',version,locale_arg,'merchant-welcome:'||uid,clock_timestamp()+interval '2 days')
  ON CONFLICT(dedupe_key) DO NOTHING;
 END IF;
 RETURN jsonb_build_object('id',uid,'version',version);
EXCEPTION WHEN unique_violation THEN
 -- Two sign-ups at once with the same number or address: the second one signs in instead.
 GET STACKED DIAGNOSTICS taken=CONSTRAINT_NAME;
 RETURN jsonb_build_object('conflict',CASE WHEN taken='users_login_phone_key' THEN 'phone' ELSE 'email' END);
END $$;
REVOKE ALL ON FUNCTION register_merchant_owner(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION register_merchant_owner(text,text,text,text,text) TO nuqta_auth;

-- An owner who started with a phone number only adds their email later (used to recover the password).
CREATE FUNCTION add_owner_email(user_arg uuid,email_arg text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE old_email text;
BEGIN
 SELECT email INTO old_email FROM users WHERE id=user_arg AND status='active' FOR UPDATE;
 IF NOT FOUND OR deliverable_email(old_email) THEN RAISE EXCEPTION 'NQ:FORBIDDEN'; END IF;
 IF EXISTS (SELECT 1 FROM users WHERE email=email_arg) THEN RETURN false; END IF;
 UPDATE users SET email=email_arg WHERE id=user_arg;
 UPDATE staff_memberships SET email=email_arg WHERE user_id=user_arg;
 UPDATE merchants m SET contact_email=email_arg FROM merchant_onboarding_drafts d
 WHERE d.owner_id=user_arg AND d.merchant_id=m.id AND m.contact_email='';
 RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION add_owner_email(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION add_owner_email(uuid,text) TO nuqta_auth;

SELECT pg_temp.patch_function('claim_auth_mail()',
 $o$WHERE u.id=j.user_id AND u.status='active') OR$o$,
 $n$WHERE u.id=j.user_id AND u.status='active' AND deliverable_email(u.email)) OR$n$);

-- Publishing: a shop that is not on its free trial goes live after its transfer is verified. A new
-- shop starts with the owner's phone, its kind of business, and one stamp per visit (an hour apart).
SELECT pg_temp.patch_function('publish_merchant_onboarding(uuid,integer)',
 $o$ IF o.confirmed_at IS NULL AND onboarding_owner_needs_review(d.owner_id) THEN$o$,
 $n$ IF o.confirmed_at IS NULL AND NOT trial THEN$n$);
SELECT pg_temp.patch_function('publish_merchant_onboarding(uuid,integer)',
 $o$ UPDATE merchant_onboarding_drafts SET merchant_id=mid,published_order_id=o.id,$o$,
 $n$ UPDATE merchants SET contact_phone=coalesce(owner_row.login_phone,contact_phone),
  contact_email=CASE WHEN deliverable_email(contact_email) THEN contact_email ELSE '' END,
  business_category=CASE d.details->>'shopType' WHEN 'cafe' THEN 'cafe' WHEN 'juice' THEN 'cafe' WHEN 'restaurant' THEN 'restaurant'
   WHEN 'bakery' THEN 'bakery' WHEN 'dessert' THEN 'bakery' ELSE business_category END,
  business_category_confirmed=coalesce(d.details->>'shopType','other')<>'other'
 WHERE id=mid;
 UPDATE stamp_collection_settings SET cooldown_minutes=60 WHERE merchant_id=mid;
 UPDATE merchant_onboarding_drafts SET merchant_id=mid,published_order_id=o.id,$n$);

-- ---------------------------------------------------------------- menu orders

ALTER TABLE menu_orders
 ADD COLUMN reject_reason text CHECK (reject_reason IN ('sold_out','closed','busy','other')),
 ADD COLUMN ready_at timestamptz;
ALTER TABLE menu_orders DROP CONSTRAINT menu_orders_status_check;
ALTER TABLE menu_orders ADD CONSTRAINT menu_orders_status_check
 CHECK (status IN ('new','accepted','ready','completed','rejected','cancelled'));
ALTER TABLE menu_orders DROP CONSTRAINT menu_orders_paid_not_rejected;
ALTER TABLE menu_orders ADD CONSTRAINT menu_orders_paid_not_rejected
 CHECK (status NOT IN ('rejected','cancelled') OR paid_at IS NULL);
GRANT UPDATE (reject_reason,ready_at) ON menu_orders TO nuqta_runtime;
CREATE INDEX menu_orders_paid_day ON menu_orders (merchant_id,paid_at) WHERE paid_at IS NOT NULL;

ALTER TABLE branches
 ADD COLUMN orders_paused_until timestamptz,
 ADD COLUMN orders_open_at time,
 ADD COLUMN orders_close_at time,
 ADD CONSTRAINT branch_order_hours CHECK ((orders_open_at IS NULL)=(orders_close_at IS NULL)
  AND orders_open_at IS DISTINCT FROM orders_close_at OR orders_open_at IS NULL AND orders_close_at IS NULL);
ALTER TABLE merchant_menus ADD COLUMN sold_out uuid[] NOT NULL DEFAULT '{}';

-- 'open', 'paused' (by the team) or 'closed' (outside the hours; they may run past midnight).
CREATE FUNCTION branch_orders_state(b branches,zone text) RETURNS text
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN b.orders_paused_until>clock_timestamp() THEN 'paused'
  WHEN b.orders_open_at IS NULL THEN 'open'
  WHEN b.orders_open_at<b.orders_close_at AND (clock_timestamp() AT TIME ZONE zone)::time BETWEEN b.orders_open_at AND b.orders_close_at THEN 'open'
  WHEN b.orders_open_at>b.orders_close_at AND ((clock_timestamp() AT TIME ZONE zone)::time>=b.orders_open_at OR (clock_timestamp() AT TIME ZONE zone)::time<b.orders_close_at) THEN 'open'
  ELSE 'closed' END
$$;
REVOKE ALL ON FUNCTION branch_orders_state(branches,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION branch_orders_state(branches,text) TO nuqta_runtime;

-- Any member of the branch's team pauses or resumes its orders; NULL minutes resumes, 0 is "until resumed".
CREATE FUNCTION pause_branch_orders(merchant_arg uuid,branch_arg uuid,minutes_arg integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT branch_access(merchant_arg,branch_arg) THEN RAISE EXCEPTION 'NQ:NOT_FOUND'; END IF;
 UPDATE branches SET orders_paused_until=CASE WHEN minutes_arg IS NULL THEN NULL WHEN minutes_arg=0 THEN 'infinity'::timestamptz
  ELSE clock_timestamp()+make_interval(mins=>minutes_arg) END
 WHERE merchant_id=merchant_arg AND id=branch_arg;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION pause_branch_orders(uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pause_branch_orders(uuid,uuid,integer) TO nuqta_runtime;

-- Sold out is kept beside the menu, so the owner's open editor and the cashier never overwrite each other.
CREATE FUNCTION menu_with_sold_out(menu jsonb,sold uuid[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN menu IS NULL OR cardinality(sold)=0 THEN menu ELSE jsonb_set(menu,'{categories}',
  (SELECT coalesce(jsonb_agg(jsonb_set(c.v,'{items}',
     (SELECT coalesce(jsonb_agg(CASE WHEN i.v->>'id'=ANY(sold::text[]) THEN jsonb_set(i.v,'{available}','false') ELSE i.v END ORDER BY i.n),'[]'::jsonb)
      FROM jsonb_array_elements(c.v->'items') WITH ORDINALITY i(v,n))) ORDER BY c.n),'[]'::jsonb)
   FROM jsonb_array_elements(menu->'categories') WITH ORDINALITY c(v,n))) END
$$;
REVOKE ALL ON FUNCTION menu_with_sold_out(jsonb,uuid[]) FROM PUBLIC;
CREATE FUNCTION set_menu_item_sold_out(merchant_arg uuid,item_arg uuid,sold_arg boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT tenant_access(merchant_arg) THEN RAISE EXCEPTION 'NQ:NOT_FOUND'; END IF;
 UPDATE merchant_menus SET sold_out=CASE WHEN sold_arg THEN array_append(array_remove(sold_out,item_arg),item_arg)
   ELSE array_remove(sold_out,item_arg) END
 WHERE merchant_id=merchant_arg AND (NOT sold_arg OR jsonb_path_exists(published,'$.categories[*].items[*] ? (@.id==$id)',jsonb_build_object('id',item_arg)));
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION set_menu_item_sold_out(uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_menu_item_sold_out(uuid,uuid,boolean) TO nuqta_runtime;
CREATE FUNCTION staff_menu_stock(merchant_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.v->>'id','name',i.v->'name','category',c.v->'name',
   'available',(i.v->>'available')::boolean,'soldOut',(i.v->>'id')::uuid=ANY(mm.sold_out)) ORDER BY c.n,i.n)
  FROM jsonb_array_elements(mm.published->'categories') WITH ORDINALITY c(v,n)
  CROSS JOIN LATERAL jsonb_array_elements(c.v->'items') WITH ORDINALITY i(v,n)),'[]'::jsonb)
 FROM merchant_menus mm WHERE mm.merchant_id=merchant_arg AND tenant_access(merchant_arg)
$$;
REVOKE ALL ON FUNCTION staff_menu_stock(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staff_menu_stock(uuid) TO nuqta_runtime;

SELECT pg_temp.patch_function('published_merchant_menu(text)',
 $o$'menu', mm.published)$o$,$n$'menu', menu_with_sold_out(mm.published, mm.sold_out))$n$);
SELECT pg_temp.patch_function('published_merchant_menu(text)',
 $o$merchant_menu_level(m.id) <> 'display'$o$,$n$merchant_menu_level(m.id) <> 'display' AND merchant_service_open(m.id)$n$);
SELECT pg_temp.patch_function('published_merchant_menu(text)',
 $o$'located', b.latitude IS NOT NULL)$o$,
 $n$'located', b.latitude IS NOT NULL, 'orders', branch_orders_state(b, m.timezone))$n$);
SELECT pg_temp.patch_function('menu_order_target(text)',
 $o$'menu', mm.published)$o$,$n$'menu', menu_with_sold_out(mm.published, mm.sold_out))$n$);
SELECT pg_temp.patch_function('menu_order_target(text)',
 $o$merchant_menu_level(m.id) NOT IN ('display', 'none')$o$,
 $n$merchant_menu_level(m.id) NOT IN ('display', 'none') AND merchant_service_open(m.id)$n$);
SELECT pg_temp.patch_function(sig,
 $o$merchant_menu_level(m.id) NOT IN ('display', 'none')$o$,
 $n$merchant_menu_level(m.id) NOT IN ('display', 'none') AND merchant_service_open(m.id)$n$)
FROM (VALUES
 ('place_branch_menu_order(text,uuid,uuid,text,jsonb,integer,bigint,text,text,uuid)'::regprocedure),
 ('place_menu_order(text,uuid,uuid,text,jsonb,integer,bigint,text,text)'::regprocedure)) v(sig);
SELECT pg_temp.patch_function('place_branch_menu_order(text,uuid,uuid,text,jsonb,integer,bigint,text,text,uuid)',
 $o$    RETURN jsonb_build_object('branch', false);
  END IF;$o$,
 $n$    RETURN jsonb_build_object('branch', false);
  END IF;
  IF (SELECT branch_orders_state(b, zone) FROM branches b WHERE b.id = branch_arg) <> 'open' THEN
    RETURN jsonb_build_object('closed', (SELECT branch_orders_state(b, zone) FROM branches b WHERE b.id = branch_arg));
  END IF;$n$);
-- The per-phone limit also holds when one phone sends many orders at the same moment.
SELECT pg_temp.patch_function('place_branch_menu_order(text,uuid,uuid,text,jsonb,integer,bigint,text,text,uuid)',
 $o$  IF (SELECT count(*) FROM menu_orders WHERE visitor = visitor_arg AND created_at > now() - interval '10 minutes') >= 6$o$,
 $n$  PERFORM pg_advisory_xact_lock(hashtextextended('menu_visitor:' || visitor_arg::text, 0));
  IF (SELECT count(*) FROM menu_orders WHERE visitor = visitor_arg AND created_at > now() - interval '10 minutes') >= 6$n$);
SELECT pg_temp.patch_function('public_menu_order(text,uuid,text)',
 $o$'branchName', b.name,$o$,
 $n$'branchName', b.name, 'rejectReason', o.reject_reason, 'readyAt', o.ready_at,$n$);

-- The customer takes back an order nobody at the shop has touched yet.
CREATE FUNCTION cancel_menu_order(code_arg text,id_arg uuid,token_hash_arg text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o menu_orders;
BEGIN
 SELECT x.* INTO o FROM menu_orders x JOIN merchant_menus mm ON mm.merchant_id=x.merchant_id
 WHERE x.id=id_arg AND x.token_hash=token_hash_arg AND mm.public_code=code_arg FOR UPDATE OF x;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF o.status='new' AND o.paid_at IS NULL THEN
  UPDATE menu_orders SET status='cancelled',updated_at=now() WHERE id=o.id;
  RETURN 'cancelled';
 END IF;
 RETURN o.status;
END $$;
REVOKE ALL ON FUNCTION cancel_menu_order(text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cancel_menu_order(text,uuid,text) TO nuqta_runtime;
