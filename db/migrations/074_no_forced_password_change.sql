-- Product decision (2026-11-29): a password the platform admin or the shop owner sets for someone
-- is handed over in person, and forcing an immediate change made every new account a hurdle.
-- Admin- and owner-set passwords now work straight away; anyone can still change theirs from
-- account settings, and a reset link still lets the holder choose a password only they know.
-- The column and the API check stay, so the requirement can return per account if ever needed.
CREATE OR REPLACE FUNCTION pg_temp.patch_function(sig regprocedure,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text;n integer;
BEGIN
 def:=pg_get_functiondef(sig);
 n:=(length(def)-length(replace(def,old_text,'')))/length(old_text);
 IF n<>1 THEN RAISE EXCEPTION 'patch_function %: expected exactly one match, found %',sig,n;END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;
SELECT pg_temp.patch_function('create_staff_password_account(uuid,text,text,text,integer,uuid[])',
 'hash_arg,1,true) ON CONFLICT(email)',
 'hash_arg,1,false) ON CONFLICT(email)');
SELECT pg_temp.patch_function('create_platform_admin(text,text,text,text)',
 '''platform_admin'',hash_arg,1,true)',
 '''platform_admin'',hash_arg,1,false)');
SELECT pg_temp.patch_function('manage_staff_security(uuid,uuid,text,text,integer,text)',
 'password_must_change=true WHERE id=uid;',
 'password_must_change=false WHERE id=uid;');
SELECT pg_temp.patch_function('manage_platform_admin(uuid,text,text,integer,text)',
 'password_must_change=true WHERE id=uid;',
 'password_must_change=false WHERE id=uid;');
DROP FUNCTION pg_temp.patch_function(regprocedure,text,text);
-- People already waiting on the change screen go straight in on their next request.
UPDATE users SET password_must_change=false WHERE password_must_change;
