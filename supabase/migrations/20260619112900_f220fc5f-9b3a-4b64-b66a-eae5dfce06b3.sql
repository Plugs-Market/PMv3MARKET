
CREATE TABLE public.blog_post_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  user_id uuid,
  visitor_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX blog_post_views_user_uniq ON public.blog_post_views(post_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX blog_post_views_visitor_uniq ON public.blog_post_views(post_id, visitor_id) WHERE user_id IS NULL AND visitor_id IS NOT NULL;
CREATE INDEX blog_post_views_post_idx ON public.blog_post_views(post_id);
GRANT ALL ON public.blog_post_views TO service_role;
ALTER TABLE public.blog_post_views ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.blog_post_views FOR ALL USING (false) WITH CHECK (false);
