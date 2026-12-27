-- A shop's first branch starts from its place on the map instead of a typed address. Both are
-- optional: a branch without a place gets one later from the Branches page.
CREATE FUNCTION pg_temp.patch_093(sig text,old_text text,new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text:=pg_get_functiondef(sig::regprocedure);
BEGIN
 IF (length(def)-length(replace(def,old_text,'')))/length(old_text)<>1 THEN
  RAISE EXCEPTION '%: expected exactly one "%"',sig,old_text;
 END IF;
 EXECUTE replace(def,old_text,new_text);
END $$;
SELECT pg_temp.patch_093('publish_merchant_onboarding(uuid,integer)',
 $o$ OR coalesce(length(trim(settings->>'branchAddress')),0)<2 THEN$o$,$n$ THEN$n$);
SELECT pg_temp.patch_093('publish_merchant_onboarding(uuid,integer)',
 $o$INSERT INTO branches(merchant_id,name,address) VALUES(mid,settings->>'branchName',settings->>'branchAddress')$o$,
 $n$INSERT INTO branches(merchant_id,name,address,latitude,longitude)
 VALUES(mid,settings->>'branchName',coalesce(settings->>'branchAddress',''),
  (settings#>>'{branchLocation,latitude}')::double precision,(settings#>>'{branchLocation,longitude}')::double precision)$n$);
