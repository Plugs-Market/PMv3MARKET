
ALTER TABLE public.theme_palettes
  ADD COLUMN IF NOT EXISTS card text NOT NULL DEFAULT '210 20% 12%',
  ADD COLUMN IF NOT EXISTS card_foreground text NOT NULL DEFAULT '0 0% 95%',
  ADD COLUMN IF NOT EXISTS popover text NOT NULL DEFAULT '210 20% 12%',
  ADD COLUMN IF NOT EXISTS popover_foreground text NOT NULL DEFAULT '0 0% 95%',
  ADD COLUMN IF NOT EXISTS destructive text NOT NULL DEFAULT '0 84% 60%',
  ADD COLUMN IF NOT EXISTS destructive_foreground text NOT NULL DEFAULT '0 0% 98%';

ALTER TABLE public.theme_settings
  ADD COLUMN IF NOT EXISTS card text,
  ADD COLUMN IF NOT EXISTS card_foreground text,
  ADD COLUMN IF NOT EXISTS popover text,
  ADD COLUMN IF NOT EXISTS popover_foreground text,
  ADD COLUMN IF NOT EXISTS destructive text,
  ADD COLUMN IF NOT EXISTS destructive_foreground text;

-- Ajuste les palettes intégrées existantes pour rester cohérentes
UPDATE public.theme_palettes SET
  card = '220 40% 8%', card_foreground = '180 100% 90%',
  popover = '220 40% 8%', popover_foreground = '180 100% 90%',
  destructive = '350 90% 55%', destructive_foreground = '0 0% 98%'
WHERE is_builtin = true AND name ILIKE '%néon cyber%';

UPDATE public.theme_palettes SET
  card = '270 30% 10%', card_foreground = '280 30% 92%',
  popover = '270 30% 10%', popover_foreground = '280 30% 92%',
  destructive = '340 85% 55%', destructive_foreground = '0 0% 98%'
WHERE is_builtin = true AND name ILIKE '%magie noire%';

UPDATE public.theme_palettes SET
  card = '210 55% 12%', card_foreground = '190 60% 92%',
  popover = '210 55% 12%', popover_foreground = '190 60% 92%',
  destructive = '10 80% 55%', destructive_foreground = '0 0% 98%'
WHERE is_builtin = true AND name ILIKE '%océan%';
