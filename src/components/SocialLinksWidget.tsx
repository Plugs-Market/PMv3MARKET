import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ExternalLink } from "lucide-react";

interface SocialLink {
  id: string;
  title: string;
  url: string;
  description: string;
  icon_url: string;
}

const CACHE_KEY = "social_links_cache";
const CACHE_TTL = 5 * 60 * 1000;

function readCache(): SocialLink[] | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { data, ts } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) return null;
    return data;
  } catch { return null; }
}

function writeCache(data: SocialLink[]) {
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ data, ts: Date.now() })); } catch {}
}

const SocialLinksWidget = () => {
  const [links, setLinks] = useState<SocialLink[]>(() => readCache() || []);
  const [loading, setLoading] = useState(() => !readCache());
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;

    const cached = readCache();
    if (cached) { setLinks(cached); setLoading(false); }

    supabase
      .from("social_links")
      .select("id, title, url, description, icon_url, sort_order, is_active")
      .eq("is_active", true)
      .order("sort_order")
      .then(({ data, error }) => {
        if (!error && data) {
          const mapped: SocialLink[] = data.map((r) => ({
            id: r.id,
            title: r.title,
            url: r.url,
            description: r.description,
            icon_url: r.icon_url,
          }));
          setLinks(mapped);
          writeCache(mapped);
        }
        setLoading(false);
      });
  }, []);

  if (loading && links.length === 0) return null;
  if (links.length === 0) return null;

  return (
    <div className="space-y-3 mb-6">
      {links.map((link) => (
        <a
          key={link.id}
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow-sm"
        >
          {link.icon_url ? (
            <img src={link.icon_url} alt={link.title} className="w-10 h-10 rounded-lg object-cover shrink-0" />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center shrink-0">
              <ExternalLink size={20} className="text-primary" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-foreground font-medium text-sm truncate">{link.title}</p>
            {link.description && (
              <p className="text-muted-foreground text-xs truncate">{link.description}</p>
            )}
          </div>
          <ExternalLink size={16} className="text-muted-foreground shrink-0" />
        </a>
      ))}
    </div>
  );
};

export default SocialLinksWidget;
