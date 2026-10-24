-- Le RPC de maintenance doit pouvoir dépasser les 8 secondes du rôle API.
-- Réglage ciblé : aucune modification des limites globales ou des droits.
ALTER FUNCTION public.compact_automation_logs(boolean) SET statement_timeout = '60s';
ALTER FUNCTION public.compact_automation_logs(boolean) SET lock_timeout = '5s';