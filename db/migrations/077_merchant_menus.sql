CREATE TABLE merchant_menus (
  merchant_id uuid PRIMARY KEY REFERENCES merchants(id) ON DELETE CASCADE,
  public_code text NOT NULL UNIQUE CHECK (public_code ~ '^[a-f0-9]{32}$'),
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
  published jsonb CHECK (jsonb_typeof(published) = 'object'),
  revision integer NOT NULL CHECK (revision >= 2)
);
REVOKE ALL ON merchant_menus FROM PUBLIC;
ALTER TABLE merchant_menus ENABLE ROW LEVEL SECURITY;
CREATE POLICY merchant_menu_owner ON merchant_menus TO nuqta_runtime
  USING (merchant_owner(merchant_id)) WITH CHECK (merchant_owner(merchant_id));
GRANT SELECT, INSERT, UPDATE (draft, published, revision) ON merchant_menus TO nuqta_runtime;

CREATE FUNCTION published_merchant_menu(code_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('merchant', jsonb_build_object('name', m.name), 'menu', mm.published)
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL AND m.status IN ('active', 'trial')
$$;
REVOKE ALL ON FUNCTION published_merchant_menu(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION published_merchant_menu(text) TO nuqta_runtime;
