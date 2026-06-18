import { useEffect, useState } from "react";
import { ArrowLeft, MessageSquare, Trash2, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { markdownUser } from "@/lib/markdownUser";

interface CommentRow {
  id: string;
  post_id: string;
  author_name: string;
  content: string;
  is_hidden: boolean;
  created_at: string;
}

const AdminBlogComments = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const isDemo = user?.grade === "Demo Admin";
  const [items, setItems] = useState<CommentRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", { body: { action: "list_comments", session_token: token } });
    if (data?.success) setItems(data.items || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const act = async (action: string, id: string) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", { body: { action, session_token: token, id } });
    if (!data?.success) { toast.error(data?.error || "Erreur"); return; }
    load();
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <MessageSquare className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Commentaires</h2>
      </div>

      {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> :
        items.length === 0 ? <p className="text-sm text-muted-foreground">Aucun commentaire.</p> :
        <ul className="space-y-2">
          {items.map((c) => (
            <li key={c.id} className="rounded-xl bg-card card-neon-border p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-semibold text-primary">{c.author_name}</span>
                <div className="flex items-center gap-2">
                  {c.is_hidden && <span className="text-[10px] px-1.5 py-0.5 rounded bg-destructive/20 text-destructive">Masqué</span>}
                  <button onClick={() => act(c.is_hidden ? "show_comment" : "hide_comment", c.id)} disabled={isDemo}
                    className="text-muted-foreground hover:text-primary disabled:opacity-40">
                    {c.is_hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <button onClick={() => act("delete_comment", c.id)} disabled={isDemo}
                    className="text-muted-foreground hover:text-destructive disabled:opacity-40">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <div className="text-sm text-foreground break-words" dangerouslySetInnerHTML={{ __html: markdownUser(c.content) }} />
            </li>
          ))}
        </ul>
      }
    </div>
  );
};

export default AdminBlogComments;
