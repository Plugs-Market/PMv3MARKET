GRANT ALL ON public.meetup_order_forms TO service_role;
GRANT SELECT ON public.meetup_order_forms TO anon, authenticated;

INSERT INTO public.meetup_order_forms (product_type, title, form_fields, is_active, updated_at)
VALUES (
  'LIVRAISON',
  'Informations LIVRAISON',
  '[
    {"id":"f_creneau","label":"CRENAUX HORRAIRE ?","placeholder":"17h / 20h","type":"text","required":true},
    {"id":"f_tel","label":"NUM DE TEL","placeholder":"0606060606","type":"text","required":true},
    {"id":"f_adresse","label":"ADRESSE COMPLETE","placeholder":"10 rue albert, 47000 agen","type":"text","required":true}
  ]'::jsonb,
  true,
  now()
)
ON CONFLICT (product_type) DO UPDATE
SET title = EXCLUDED.title,
    form_fields = EXCLUDED.form_fields,
    is_active = EXCLUDED.is_active,
    updated_at = now();