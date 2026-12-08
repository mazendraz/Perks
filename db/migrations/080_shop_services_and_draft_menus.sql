-- What a shop bought: the loyalty card, the digital menu, or both.
ALTER TABLE merchants ADD COLUMN services text NOT NULL DEFAULT 'both'
  CHECK (services IN ('both', 'loyalty', 'menu'));

-- A menu prepared by the Perks team while setting up a new shop. Its pictures keep their ids
-- when the shop is activated, so the menu needs no rewriting.
CREATE TABLE provisioning_menus (
  draft_id uuid PRIMARY KEY REFERENCES provisioning_drafts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users(id),
  menu jsonb NOT NULL CHECK (jsonb_typeof(menu) = 'object'),
  revision integer NOT NULL CHECK (revision >= 2)
);
CREATE TABLE provisioning_photos (
  id uuid PRIMARY KEY,
  draft_id uuid NOT NULL REFERENCES provisioning_drafts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users(id),
  bytes integer NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX provisioning_photos_draft ON provisioning_photos (draft_id);
ALTER TABLE provisioning_menus ENABLE ROW LEVEL SECURITY;
ALTER TABLE provisioning_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY draft_menu_access ON provisioning_menus
  USING (is_platform_admin() AND created_by = app_user())
  WITH CHECK (is_platform_admin() AND created_by = app_user());
CREATE POLICY draft_photo_access ON provisioning_photos
  USING (is_platform_admin() AND created_by = app_user())
  WITH CHECK (is_platform_admin() AND created_by = app_user());
GRANT SELECT, INSERT, UPDATE, DELETE ON provisioning_menus TO nuqta_runtime;
GRANT SELECT, INSERT, DELETE ON provisioning_photos TO nuqta_runtime;

-- Activation hands the prepared menu to the new shop. Admins can add one, never read or change it.
CREATE POLICY merchant_menu_activation ON merchant_menus FOR INSERT TO nuqta_runtime
  WITH CHECK (is_platform_admin());

-- A menu is public only for shops that have the menu, and invites only to a card they have.
CREATE OR REPLACE FUNCTION menu_loyalty(merchant_arg uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('slug', m.slug, 'reward', v.reward_title)
  FROM merchants m
  JOIN programs p ON p.merchant_id = m.id AND p.status = 'active'
  JOIN program_versions v ON v.id = p.current_version_id AND (v.ends_at IS NULL OR v.ends_at > now())
  WHERE m.id = merchant_arg AND m.status IN ('active', 'trial') AND m.services <> 'menu'
  ORDER BY p.created_at, p.id
  LIMIT 1
$$;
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
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND m.status IN ('active', 'trial') AND m.services <> 'loyalty'
$$;
CREATE OR REPLACE FUNCTION published_menu_image(code_arg text, asset_arg uuid)
  RETURNS TABLE (storage_key text, mime text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.storage_key, a.mime
  FROM merchant_menus mm
  JOIN merchants m ON m.id = mm.merchant_id AND m.status IN ('active', 'trial')
    AND m.services <> 'loyalty'
  JOIN assets a ON a.merchant_id = mm.merchant_id AND a.id = asset_arg
  WHERE mm.public_code = code_arg AND mm.published IS NOT NULL
    AND (jsonb_path_exists(mm.published, '$.categories[*].items[*].image ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text))
      OR jsonb_path_exists(mm.published, '$.categories[*].items[*].cutout ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text))
      OR jsonb_path_exists(mm.published, '$.offers[*].image ? (@ == $id)',
                           jsonb_build_object('id', asset_arg::text)))
$$;
