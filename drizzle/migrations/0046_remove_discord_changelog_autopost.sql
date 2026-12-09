-- Suppression de la publication automatique des nouveautés (changelogs) sur Discord.
DROP TABLE IF EXISTS public.discord_changelog_posts CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.discord_changelog_config CASCADE;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
