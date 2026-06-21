UPDATE public.referral_tiers
SET label = CASE min_referrals
  WHEN 0 THEN 'Graine'
  WHEN 1 THEN 'Pousse'
  WHEN 5 THEN 'Floraison'
  WHEN 10 THEN 'Résine'
  WHEN 25 THEN 'Trichome'
  WHEN 50 THEN 'Terpène'
  WHEN 100 THEN 'Moonrock'
  WHEN 250 THEN 'Concentré'
  WHEN 500 THEN 'Hash'
  WHEN 1000 THEN 'Légende'
  ELSE label
END,
updated_at = now()
WHERE min_referrals IN (0,1,5,10,25,50,100,250,500,1000);