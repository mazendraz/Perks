-- One account, every browser (docs/CUSTOMER-IDENTITY-SCENARIOS.md, phase 6).
-- A home-screen app, Safari, Chrome and an in-app browser each keep their own cookies, so one phone
-- looks like several devices. A passkey lives in the phone itself (iCloud Keychain, Google Password
-- Manager) and all its browsers can use it: Face ID, a fingerprint or the screen lock opens the
-- customer's account in a browser that never saw it. Nothing secret is stored here, only public keys.

CREATE TABLE customer_passkeys (
 credential_id text PRIMARY KEY CHECK(credential_id ~ '^[A-Za-z0-9_-]+$' AND length(credential_id) BETWEEN 16 AND 1400),
 customer_id uuid NOT NULL REFERENCES customer_identities(customer_id) ON DELETE CASCADE,
 -- The device that added it: "Not me, remove it" removes what that device added too.
 device_id uuid REFERENCES customer_devices(id) ON DELETE SET NULL,
 public_key text NOT NULL CHECK(length(public_key)<=2000),
 algorithm integer NOT NULL CHECK(algorithm IN (-7,-257)),
 sign_count bigint NOT NULL DEFAULT 0 CHECK(sign_count>=0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_used_at timestamptz
);
CREATE INDEX customer_passkeys_customer ON customer_passkeys(customer_id);
ALTER TABLE customer_passkeys ENABLE ROW LEVEL SECURITY;
CREATE POLICY auth_customer_passkeys ON customer_passkeys FOR SELECT TO nuqta_auth USING(true);
REVOKE ALL ON customer_passkeys FROM PUBLIC;
GRANT SELECT ON customer_passkeys TO nuqta_auth;

-- One open challenge for each browser, used once.
CREATE TABLE customer_passkey_challenges (
 device_hash text PRIMARY KEY CHECK(device_hash ~ '^[a-f0-9]{64}$'),
 challenge_hash text NOT NULL CHECK(challenge_hash ~ '^[a-f0-9]{64}$'),
 purpose text NOT NULL CHECK(purpose IN ('create','use')),
 expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '5 minutes')
);
CREATE INDEX customer_passkey_challenges_expiry ON customer_passkey_challenges(expires_at);
ALTER TABLE customer_passkey_challenges ENABLE ROW LEVEL SECURITY;
CREATE POLICY auth_customer_passkey_challenges ON customer_passkey_challenges TO nuqta_auth USING(true);
REVOKE ALL ON customer_passkey_challenges FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON customer_passkey_challenges TO nuqta_auth;

ALTER TABLE customer_devices DROP CONSTRAINT customer_devices_trust_level_check;
ALTER TABLE customer_devices ADD CONSTRAINT customer_devices_trust_level_check
 CHECK(trust_level IN ('self_registered','staff_paired','otp_verified','wallet_verified','card_number','passkey_verified'));
ALTER TABLE customer_device_notices DROP CONSTRAINT customer_device_notices_kind_check;
ALTER TABLE customer_device_notices ADD CONSTRAINT customer_device_notices_kind_check
 CHECK(kind IN ('device_paired','wallet_restored','phone_verified','card_number_login','passkey_login'));

-- The account behind this browser's session. Only a browser that holds every card may add a passkey
-- (a shop-limited one would otherwise promote itself), so it gets NULL.
CREATE FUNCTION customer_passkey_account(device_arg text,session_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object('id',i.customer_id,'deviceId',d.id,'name',u.display_name,'phone',mask_customer_phone(i.phone_e164),
  'passkeys',(SELECT coalesce(jsonb_agg(p.credential_id),'[]'::jsonb) FROM customer_passkeys p WHERE p.customer_id=i.customer_id))
 FROM customer_devices d JOIN sessions s ON s.customer_device_id=d.id AND s.user_id=d.customer_id
 JOIN customer_identities i ON i.customer_id=d.customer_id JOIN users u ON u.id=d.customer_id
 WHERE d.token_hash=device_arg AND d.trust_level NOT IN ('staff_paired','card_number') AND s.id=session_arg
  AND customer_session_current(session_arg)
$$;
REVOKE ALL ON FUNCTION customer_passkey_account(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_passkey_account(text,uuid) TO nuqta_auth;

CREATE FUNCTION add_customer_passkey(device_arg text,session_arg uuid,credential_arg text,key_arg text,algorithm_arg integer,count_arg bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE account jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('customer-lifecycle:'||app_user()::text,0));
 account:=customer_passkey_account(device_arg,session_arg);
 IF account IS NULL OR jsonb_array_length(account->'passkeys')>=10 THEN RETURN false;END IF;
 INSERT INTO customer_passkeys(credential_id,customer_id,device_id,public_key,algorithm,sign_count)
  VALUES(credential_arg,(account->>'id')::uuid,(account->>'deviceId')::uuid,key_arg,algorithm_arg,count_arg) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false;END IF;
 INSERT INTO audit_events(actor_id,action,target_id,detail)
  VALUES((account->>'id')::uuid,'customer.passkey.added',(account->>'id')::uuid,jsonb_build_object('deviceId',account->>'deviceId'));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION add_customer_passkey(text,uuid,text,text,integer,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION add_customer_passkey(text,uuid,text,text,integer,bigint) TO nuqta_auth;

CREATE FUNCTION remove_customer_passkeys(device_arg text,session_arg uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE account jsonb:=customer_passkey_account(device_arg,session_arg);
BEGIN
 IF account IS NULL THEN RETURN false;END IF;
 DELETE FROM customer_passkeys WHERE customer_id=(account->>'id')::uuid;
 IF FOUND THEN INSERT INTO audit_events(actor_id,action,target_id,detail)
  VALUES((account->>'id')::uuid,'customer.passkey.removed',(account->>'id')::uuid,jsonb_build_object('deviceId',account->>'deviceId'));END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION remove_customer_passkeys(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION remove_customer_passkeys(text,uuid) TO nuqta_auth;

-- Called after the API checked the signature. Links this browser to the passkey's owner with all of
-- their cards. NULL: the passkey or the account is no longer valid.
CREATE FUNCTION consume_customer_passkey(credential_arg text,count_arg bigint,device_arg text,agent_arg text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE k customer_passkeys;d customer_devices;uid uuid;known boolean;added boolean:=false;
BEGIN
 IF device_arg !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'NQ:VALIDATION_FAILED';END IF;
 SELECT customer_id INTO uid FROM customer_passkeys WHERE credential_id=credential_arg;
 IF uid IS NULL THEN RETURN NULL;END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('customer-lifecycle:'||uid::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('device-register:'||device_arg,0));
 SELECT p.* INTO k FROM customer_passkeys p JOIN users u ON u.id=p.customer_id
  WHERE p.credential_id=credential_arg AND u.status='active' AND u.global_role='customer' FOR UPDATE OF p;
 IF NOT FOUND THEN RETURN NULL;END IF;
 -- Passkeys synced by a phone always report 0. One that counts must move forward, or it was copied.
 IF (k.sign_count>0 OR count_arg>0) AND count_arg<=k.sign_count THEN RETURN NULL;END IF;
 SELECT * INTO d FROM customer_devices WHERE token_hash=device_arg FOR UPDATE;
 known:=FOUND;
 IF known AND d.customer_id<>uid AND d.revoked_at IS NULL AND d.expires_at>clock_timestamp() THEN
  RETURN jsonb_build_object('deviceConflict',true);
 END IF;
 -- Someone else's old, ended link: its history stays theirs, so this browser gets a new identity.
 IF known AND d.customer_id<>uid THEN RETURN jsonb_build_object('newDevice',true);END IF;
 UPDATE customer_passkeys SET sign_count=count_arg,last_used_at=clock_timestamp() WHERE credential_id=credential_arg;
 IF NOT known THEN
  INSERT INTO customer_devices(customer_id,token_hash,user_agent_family,trust_level)
   VALUES(uid,device_arg,agent_arg,'passkey_verified') RETURNING * INTO d;
  added:=true;
 ELSIF d.revoked_at IS NOT NULL OR d.expires_at<=clock_timestamp()
  OR d.trust_level IN ('staff_paired','card_number') THEN
  DELETE FROM customer_device_merchants WHERE device_id=d.id;
  UPDATE customer_devices SET revoked_at=NULL,trust_level='passkey_verified',last_seen_at=clock_timestamp(),
   expires_at=clock_timestamp()+interval '365 days',user_agent_family=agent_arg WHERE id=d.id;
  added:=true;
 END IF;
 IF added THEN
  INSERT INTO customer_device_notices(customer_id,device_id,kind,paired_device_id)
   SELECT uid,o.id,'passkey_login',d.id FROM customer_devices o
   WHERE o.customer_id=uid AND o.id<>d.id AND o.revoked_at IS NULL AND o.expires_at>clock_timestamp();
  INSERT INTO audit_events(actor_id,action,target_id,detail)
   VALUES(uid,'customer.passkey.signed_in',uid,jsonb_build_object('deviceId',d.id));
 END IF;
 RETURN jsonb_build_object('customerId',uid);
END $$;
REVOKE ALL ON FUNCTION consume_customer_passkey(text,bigint,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION consume_customer_passkey(text,bigint,text,text) TO nuqta_auth;

-- "Not me, remove it" on a new browser: a passkey it added goes with it.
DO $$
DECLARE def text:=pg_get_functiondef('resolve_device_notice(uuid,uuid,boolean)'::regprocedure);
 old_text text:='  INSERT INTO audit_events(actor_id,merchant_id,action,target_id,detail)
   VALUES(me.customer_id,n.merchant_id,''customer.pairing.device_removed''';
BEGIN
 IF (length(def)-length(replace(def,old_text,'')))/length(old_text)<>1 THEN RAISE EXCEPTION 'passkey migration expected one match in resolve_device_notice';END IF;
 EXECUTE replace(def,old_text,'  DELETE FROM customer_passkeys WHERE device_id=n.paired_device_id AND customer_id=me.customer_id;
'||old_text);
END $$;

-- Deleting the account (also when a restored backup is cleaned again) deletes its passkeys.
CREATE FUNCTION delete_passkeys_with_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 DELETE FROM customer_passkeys WHERE customer_id=NEW.id;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION delete_passkeys_with_account() FROM PUBLIC;
CREATE TRIGGER delete_passkeys_with_account AFTER UPDATE OF privacy_deleted_at ON users
 FOR EACH ROW WHEN (NEW.privacy_deleted_at IS NOT NULL) EXECUTE FUNCTION delete_passkeys_with_account();

-- A card added in one browser shows up in My Cards open in another, like a new stamp does (009w).
CREATE FUNCTION notify_new_membership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_notify('nuqta_customer_activity',jsonb_build_object(
  'kind','membership','id',NEW.id,'membershipId',NEW.id,
  'merchantId',NEW.merchant_id,'branchId',NEW.origin_branch_id,'userId',NEW.user_id)::text);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION notify_new_membership() FROM PUBLIC;
CREATE TRIGGER live_membership_event AFTER INSERT ON memberships
 FOR EACH ROW WHEN (NEW.origin_branch_id IS NOT NULL) EXECUTE FUNCTION notify_new_membership();
