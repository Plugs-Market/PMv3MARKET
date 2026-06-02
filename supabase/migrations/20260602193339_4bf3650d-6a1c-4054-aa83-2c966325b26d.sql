
-- Nettoyage des doublons de visiteurs anonymes dans user_session_history
-- Pour chaque (ip_hash, ua_hash), on fusionne toutes les lignes 'visitor:*' en une seule
-- avec un subject_key déterministe = 'visitor:' || sha256(ip_hash|ua_hash) (32 premiers car)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

WITH visitor_groups AS (
  SELECT
    ip_hash,
    ua_hash,
    'visitor:' || substr(encode(digest(ip_hash || '|' || COALESCE(ua_hash, ''), 'sha256'), 'hex'), 1, 32) AS new_subject_key,
    MIN(first_seen_at) AS first_seen,
    MAX(last_seen_at) AS last_seen,
    SUM(COALESCE(seen_count, 1)) AS total_count,
    (ARRAY_AGG(id ORDER BY first_seen_at ASC))[1] AS keep_id,
    ARRAY_AGG(id) AS all_ids
  FROM public.user_session_history
  WHERE subject_key LIKE 'visitor:%'
  GROUP BY ip_hash, ua_hash
)
UPDATE public.user_session_history h
SET
  subject_key = vg.new_subject_key,
  first_seen_at = vg.first_seen,
  last_seen_at = vg.last_seen,
  seen_count = vg.total_count
FROM visitor_groups vg
WHERE h.id = vg.keep_id;

-- Supprimer les doublons (toutes les lignes visiteurs sauf la "keep_id")
DELETE FROM public.user_session_history h
USING (
  SELECT
    ip_hash,
    ua_hash,
    (ARRAY_AGG(id ORDER BY first_seen_at ASC))[1] AS keep_id
  FROM public.user_session_history
  WHERE subject_key LIKE 'visitor:%'
  GROUP BY ip_hash, ua_hash
) vg
WHERE h.subject_key LIKE 'visitor:%'
  AND h.ip_hash = vg.ip_hash
  AND COALESCE(h.ua_hash, '') = COALESCE(vg.ua_hash, '')
  AND h.id <> vg.keep_id;
