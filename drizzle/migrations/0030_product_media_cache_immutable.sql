UPDATE storage.objects
SET metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{cacheControl}', '"max-age=31536000, immutable"')
WHERE bucket_id = 'product-images'
  AND coalesce(metadata->>'cacheControl', '') <> 'max-age=31536000, immutable';