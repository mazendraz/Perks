-- The program a menu invites customers to: the shop's first running one. The number of stamps
-- stays out: customers see it on their own card.
CREATE FUNCTION menu_loyalty(merchant_arg uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('slug', m.slug, 'reward', v.reward_title)
  FROM merchants m
  JOIN programs p ON p.merchant_id = m.id AND p.status = 'active'
  JOIN program_versions v ON v.id = p.current_version_id AND (v.ends_at IS NULL OR v.ends_at > now())
  WHERE m.id = merchant_arg AND m.status IN ('active', 'trial')
  ORDER BY p.created_at, p.id
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION menu_loyalty(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION menu_loyalty(uuid) TO nuqta_runtime;

CREATE OR REPLACE FUNCTION published_merchant_menu(code_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'merchant', jsonb_build_object(
      'id', m.id, 'name', m.name, 'logoAssetId', m.logo_asset_id,
      'primary', m.primary_color, 'accent', m.accent_color, 'surface', m.surface_color,
      'font', m.brand_font),
    'loyalty', menu_loyalty(m.id),
    'menu', mm.published)
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL AND m.status IN ('active', 'trial')
$$;

-- A product without its background is public under the same rule as its photo.
CREATE OR REPLACE FUNCTION published_menu_image(code_arg text, asset_arg uuid)
  RETURNS TABLE (storage_key text, mime text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.storage_key, a.mime
  FROM merchant_menus mm
  JOIN merchants m ON m.id = mm.merchant_id AND m.status IN ('active', 'trial')
  JOIN assets a ON a.merchant_id = mm.merchant_id AND a.id = asset_arg
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND (jsonb_path_exists(mm.published, '$.categories[*].items[*].image ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text))
      OR jsonb_path_exists(mm.published, '$.categories[*].items[*].cutout ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text))
      OR jsonb_path_exists(mm.published, '$.offers[*].image ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text)))
$$;
