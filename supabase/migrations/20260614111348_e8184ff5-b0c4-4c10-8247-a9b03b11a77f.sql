ALTER TABLE public.discord_verification_uses RENAME COLUMN ip TO ip_encrypted;
UPDATE public.discord_verification_uses SET ip_encrypted = NULL WHERE ip_encrypted IS NOT NULL;