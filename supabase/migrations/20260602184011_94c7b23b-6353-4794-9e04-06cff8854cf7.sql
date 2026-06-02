-- Add actions for listing banned site users and unbanning them
-- This is a data-only migration, no schema changes needed

-- No SQL needed for this migration as we only add Edge Function logic
-- The app_users table already has is_banned, banned_at, ban_until, ban_reason columns
-- The telegram_interactions table already has is_banned, banned_at, ban_until, ban_reason columns
