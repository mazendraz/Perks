-- The menu's first page may have a picture behind the shop name: public under the same rule as
-- the product photos and offers.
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
                           jsonb_build_object('id', asset_arg::text))
      OR mm.published #>> '{look,heroImage}' = asset_arg::text)
$$;
