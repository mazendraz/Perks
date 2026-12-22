-- Google and Apple sign-in for shop owners.
--  * An account is tied to the provider's own permanent id, never to an email that can change or hide.
--  * An email the provider confirmed never opens an existing account by itself: sign-up does not prove
--    emails, so the account's password is asked once before the two are joined.
-- Additive for the running release. Off until the provider keys are set.

CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;

CREATE TABLE user_identities (
 provider text NOT NULL CHECK (provider IN ('google','apple')),
 subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 -- What the provider said when the two were joined: shown to the owner, never used to find them.
 email text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (provider,subject),
 UNIQUE (user_id,provider)
);
-- One attempt: the trip to the provider, then (for a new person) the questions that finish it.
CREATE TABLE social_sign_ins (
 token_hash text PRIMARY KEY,
 provider text NOT NULL CHECK (provider IN ('google','apple')),
 state_hash text NOT NULL,
 nonce text NOT NULL,
 verifier text NOT NULL,
 locale text NOT NULL DEFAULT 'ar' CHECK (locale IN ('ar','en')),
 -- Set when a signed-in owner is adding the provider to their own account.
 link_user uuid REFERENCES users(id) ON DELETE CASCADE,
 subject text,
 email text,
 name text,
 attempts integer NOT NULL DEFAULT 0,
 expires_at timestamptz NOT NULL
);
CREATE INDEX social_sign_ins_expiry ON social_sign_ins(expires_at);
ALTER TABLE user_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_sign_ins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON user_identities,social_sign_ins FROM PUBLIC;
GRANT SELECT,INSERT,DELETE ON user_identities TO nuqta_auth;
GRANT SELECT,INSERT,UPDATE,DELETE ON social_sign_ins TO nuqta_auth;
CREATE POLICY user_identities_auth ON user_identities USING (current_user='nuqta_auth') WITH CHECK (current_user='nuqta_auth');
CREATE POLICY social_sign_ins_auth ON social_sign_ins USING (current_user='nuqta_auth') WITH CHECK (current_user='nuqta_auth');

-- An owner who only uses Google or Apple has no password. That is a finished account, not a sign-up
-- that stopped half way: nobody may take it over by signing up with the same email.
SELECT pg_temp.patch_function('register_merchant_owner(text,text,text,text,text)',
 $o$WHERE id=uid AND status='active' AND password_hash IS NULL)$o$,
 $n$WHERE id=uid AND status='active' AND password_hash IS NULL
       AND NOT EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id=uid))$n$);

-- A new owner from Google or Apple: name and phone, no password. Everything in one transaction.
CREATE FUNCTION register_social_owner(provider_arg text,subject_arg text,identity_email text,name_arg text,phone_arg text,email_arg text,locale_arg text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result jsonb; uid uuid;
BEGIN
 result:=register_merchant_owner(name_arg,phone_arg,email_arg,NULL,locale_arg);
 IF result ? 'conflict' THEN RETURN result; END IF;
 uid:=(result->>'id')::uuid;
 INSERT INTO user_identities(provider,subject,user_id,email) VALUES(provider_arg,subject_arg,uid,identity_email);
 IF email_arg IS NOT NULL THEN UPDATE users SET email_verified_at=coalesce(email_verified_at,clock_timestamp()) WHERE id=uid; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION register_social_owner(text,text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION register_social_owner(text,text,text,text,text,text,text) TO nuqta_auth;
