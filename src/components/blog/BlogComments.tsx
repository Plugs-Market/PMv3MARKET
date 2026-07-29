import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { BlogComment } from "@/lib/blog";
import { markdownUser } from "@/lib/markdownUser";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";

const fmt = (s: string) => {
  try { return new Date(s).toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); }
  catch { return s; }
};

const BlogComments = ({ postId }: { postId: string }) => {
  const { user } = useAuth();
  const [comments, setComments] = useState<BlogComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("blog-public", { body: { action: "list_comments", post_id: postId, session_token: token } });
    if (data?.success) setComments(data.items || []);
    setLoading(false);
  };


  useEffect(() => { load(); }, [postId]);

  const submit = async () => {
    if (!user) { toast.error("Connectez-vous pour commenter"); return; }
    if (!content.trim()) return;
    setSubmitting(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("blog-comments", {
      body: { action: "add_comment", session_token: token, post_id: postId, content: content.trim() },
    });
    setSubmitting(false);
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return;
    }
    setContent("");
    load();
  };

  const remove = async (id: string) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("blog-comments", {
      body: { action: "delete_comment", session_token: token, id },
    });
    if (data?.success) load();
  };

  const isAdmin = user?.grade === "Admin";

  return (
    <div className="mt-8">
      <h3 className="font-display text-lg font-semibold neon-text mb-4">Commentaires ({comments.length})</h3>

      {user ? (
        <div className="mb-6 space-y-2">
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Votre commentaire… (markdown: **gras**, *italique*, __souligné__, ~~barré~~, [lien](url), ```code```)"
            rows={3}
            maxLength={4000}
          />
          <div className="flex justify-end">
            <Button onClick={submit} disabled={submitting || !content.trim()}>
              Publier
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground mb-4">Connectez-vous pour commenter.</p>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun commentaire pour le moment.</p>
      ) : (
        <ul className="space-y-3">
          {comments.map((c) => (
            <li key={c.id} className="rounded-xl bg-card card-neon-border p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-semibold text-primary">{c.author_name}</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{fmt(c.created_at)}</span>
                  {(c.user_id === user?.id || isAdmin) && (
                    <button onClick={() => remove(c.id)} className="text-muted-foreground hover:text-destructive">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
              <div className="text-sm text-foreground break-words" dangerouslySetInnerHTML={{ __html: markdownUser(c.content) }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default BlogComments;
