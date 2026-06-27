UPDATE public.app_users SET ui_skin = 'neon' WHERE ui_skin IS DISTINCT FROM 'neon';
UPDATE public.site_settings SET default_theme_slug = 'neon' WHERE default_theme_slug IS DISTINCT FROM 'neon';