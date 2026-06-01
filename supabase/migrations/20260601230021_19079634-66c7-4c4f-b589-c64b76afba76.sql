UPDATE public.telegram_interactions
SET photo_url = NULL, photo_fetched_at = NULL
WHERE photo_url ILIKE '%api.telegram.org/file/bot%';