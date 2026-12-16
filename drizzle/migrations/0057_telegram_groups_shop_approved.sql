-- Kit 4.150.0 (audit de sécurité) : commandes de groupe (!giftpoints, !ban, !user…) réservées aux
-- groupes approuvés par la boutique. Les groupes déjà connus sont approuvés (comportement inchangé) ;
-- un groupe découvert ensuite doit être approuvé dans le panel ou par un administrateur de la boutique.
ALTER TABLE public.telegram_groups ADD COLUMN IF NOT EXISTS shop_approved boolean;
UPDATE public.telegram_groups SET shop_approved = true WHERE shop_approved IS NULL;
ALTER TABLE public.telegram_groups ALTER COLUMN shop_approved SET DEFAULT false;
ALTER TABLE public.telegram_groups ALTER COLUMN shop_approved SET NOT NULL;
