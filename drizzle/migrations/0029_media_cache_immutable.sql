UPDATE storage.objects
SET metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{cacheControl}', '"max-age=31536000, immutable"')
WHERE bucket_id IN ('product-images','chat-images','avatars','telegram-images','site-banners','site-banner-videos','chat-stickers')
  AND coalesce(metadata->>'cacheControl','') <> 'max-age=31536000, immutable';