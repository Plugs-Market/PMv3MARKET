-- Kit 4.148.0 : bots support démarrés par une personne (clés « support » et « support:<profil> »),
-- pour les boutons « bot » de la vérification d'abonnement. Principal / secours / Annonces
-- gardent leurs drapeaux used_*_bot.
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS started_bot_keys text[] NOT NULL DEFAULT '{}'::text[];
