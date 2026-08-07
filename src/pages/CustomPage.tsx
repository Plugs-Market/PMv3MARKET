import { useEffect, useState } from "react";
import { useNavigate, useParams } from "@/lib/router-compat";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { PageBlockRenderer, normalizePageBlocks, type PageBlock } from "@/components/AdminPageBuilder";

const CustomPage = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<PageBlock[]>([]);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const { data } = await supabase.functions.invoke("admin-pages", {
          body: { action: "get_public_page", slug },
        });
        if (cancelled) return;
        if (data?.success && data.page) {
          setTitle(data.page.title || "");
          setBlocks(normalizePageBlocks(data.page.blocks));
          document.title = data.page.title || document.title;
          if (data.page.description) {
            let meta = document.querySelector('meta[name="description"]');
            if (!meta) {
              meta = document.createElement("meta");
              meta.setAttribute("name", "description");
              document.head.appendChild(meta);
            }
            meta.setAttribute("content", String(data.page.description).slice(0, 160));
          }
        } else {
          setNotFound(true);
        }
      } catch {
        setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [slug]);

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="px-4 py-6 max-w-2xl mx-auto">
        <div className="flex items-center gap-2 mb-4">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          {!loading && (
            <h1 className="font-display text-2xl font-bold neon-text leading-tight min-w-0 flex-1">
              {notFound ? "Page introuvable" : title}
            </h1>
          )}
        </div>

        {loading ? (
          <p className="text-muted-foreground text-center py-16">Chargement…</p>
        ) : notFound ? (
          <div className="text-center py-16">
            <p className="text-sm text-muted-foreground">Cette page n'existe pas ou n'est pas publiée.</p>
          </div>
        ) : (
          <article className="space-y-4">
            {blocks.map((b) => (
              <PageBlockRenderer key={b.id} block={b} />
            ))}
          </article>
        )}
      </div>

      <ScrollToTopButton />
    </div>
  );
};

export default CustomPage;
