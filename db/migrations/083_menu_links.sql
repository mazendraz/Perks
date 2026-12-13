-- Where the shop's live menu is, for the people who need to reach it from somewhere else:
-- its staff (cashier, manager, owner) and the customers holding the shop's loyalty card.

-- The live menu's public code, only while the shop has the menu and it is published.
CREATE FUNCTION public_menu_code(merchant_arg uuid) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT mm.public_code
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.merchant_id = merchant_arg AND mm.published IS NOT NULL
    AND m.status IN ('active', 'trial') AND m.services <> 'loyalty'
$$;
REVOKE ALL ON FUNCTION public_menu_code(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_menu_code(uuid) TO nuqta_runtime;

-- A short state of the menu for anyone on the shop's team: is it live, how big is it, and
-- its public code once live. The draft itself stays the owner's.
CREATE FUNCTION staff_menu_summary(merchant_arg uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'code', CASE WHEN mm.published IS NOT NULL THEN mm.public_code END,
    'created', mm.merchant_id IS NOT NULL,
    'published', coalesce(mm.published IS NOT NULL, false),
    'changes', coalesce(mm.published IS NOT NULL AND mm.draft IS DISTINCT FROM mm.published, false),
    'categories', (SELECT count(*) FROM jsonb_array_elements(coalesce(coalesce(mm.published, mm.draft)->'categories', '[]'::jsonb)) c
                   WHERE jsonb_array_length(coalesce(c->'items', '[]'::jsonb)) > 0),
    'items', (SELECT count(*) FROM jsonb_array_elements(coalesce(coalesce(mm.published, mm.draft)->'categories', '[]'::jsonb)) c,
              jsonb_array_elements(coalesce(c->'items', '[]'::jsonb)) i))
  FROM merchants m LEFT JOIN merchant_menus mm ON mm.merchant_id = m.id
  WHERE m.id = merchant_arg AND m.services <> 'loyalty' AND tenant_access(m.id)
$$;
REVOKE ALL ON FUNCTION staff_menu_summary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staff_menu_summary(uuid) TO nuqta_runtime;
