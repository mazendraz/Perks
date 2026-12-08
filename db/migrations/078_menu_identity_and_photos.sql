-- Shop identity for the menu: one font chosen with the logo and colors, used by every menu.
ALTER TABLE merchants ADD COLUMN brand_font text NOT NULL DEFAULT 'cairo'
  CHECK (brand_font IN ('cairo','tajawal','plex','baloo','almarai','amiri','elmessiri','lalezar'));

-- Product and offer photos are stored as WebP (much lighter than PNG for photographs).
ALTER TABLE assets DROP CONSTRAINT assets_mime_check;
ALTER TABLE assets ADD CONSTRAINT assets_mime_check CHECK (mime IN ('image/png','image/webp'));

-- The public menu now carries the shop identity, so it looks like the shop and not like Perks.
CREATE OR REPLACE FUNCTION published_merchant_menu(code_arg text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'merchant', jsonb_build_object(
      'id', m.id, 'name', m.name, 'logoAssetId', m.logo_asset_id,
      'primary', m.primary_color, 'accent', m.accent_color, 'surface', m.surface_color,
      'font', m.brand_font),
    'menu', mm.published)
  FROM merchant_menus mm JOIN merchants m ON m.id = mm.merchant_id
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL AND m.status IN ('active', 'trial')
$$;

-- A photo is public only while the published menu behind that QR shows it.
CREATE FUNCTION published_menu_image(code_arg text, asset_arg uuid)
  RETURNS TABLE (storage_key text, mime text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.storage_key, a.mime
  FROM merchant_menus mm
  JOIN merchants m ON m.id = mm.merchant_id AND m.status IN ('active', 'trial')
  JOIN assets a ON a.merchant_id = mm.merchant_id AND a.id = asset_arg
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND (jsonb_path_exists(mm.published, '$.categories[*].items[*].image ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text))
      OR jsonb_path_exists(mm.published, '$.offers[*].image ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text)))
$$;
REVOKE ALL ON FUNCTION published_menu_image(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION published_menu_image(text, uuid) TO nuqta_runtime;
