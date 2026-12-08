UPDATE catalog_state
SET payload = jsonb_set(
  jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(
          payload,
          '{wings}',
          CASE
            WHEN payload->'wings' ? 'New Mem Br' THEN payload->'wings'
            ELSE (payload->'wings') || '["New Mem Br"]'::jsonb
          END
        ),
        '{wing_parent,New Mem Br}',
        '"Admin"'::jsonb
      ),
      '{wing_labels,New Mem Br}',
      '"New Member Branch"'::jsonb
    ),
    '{wing_labels_bn,New Mem Br}',
    '"নতুন সদস্য শাখা"'::jsonb
  ),
  '{wing_serials,New Mem Br}',
  '16'::jsonb
)
WHERE id = 'default';
