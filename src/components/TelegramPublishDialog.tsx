import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Send, Users, Hash, Loader2 } from "lucide-react";
import { telegramInvoke } from "@/lib/telegram-admin/telegram-admin-client";

interface TelegramGroup {
  id: string;
  chat_id: number;
  title: string | null;
  username: string | null;
  chat_type: string;
  bot_status: string;
  member_count: number | null;
}

interface ProductData {
  id: string;
  name: string;
  description?: string | null;
  price: number;
  image_url?: string | null;
  variants: { label: string; price: number }[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: ProductData;
}

const TelegramPublishDialog = ({ open, onOpenChange, product }: Props) => {
  const [groups, setGroups] = useState<TelegramGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [target, setTarget] = useState<"users" | "group">("users");
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setTarget("users");
    setSelectedGroupId(null);
    loadGroups();
  }, [open]);

  const loadGroups = async () => {
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await telegramInvoke({
      body: { action: "list_groups", session_token: token },
    });
    if (data?.success) {
      setGroups((data.groups || []).filter((g: TelegramGroup) => g.bot_status === "administrator" || g.bot_status === "member"));
    }
    setLoading(false);
  };

  const handlePublish = async () => {
    if (target === "group" && !selectedGroupId) {
      toast.error("Sélectionnez un canal ou groupe");
      return;
    }
    setSending(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await telegramInvoke({
      body: {
        action: "publish_product",
        session_token: token,
        product_id: product.id,
        product_name: product.name,
        product_description: product.description || "",
        product_price: product.price,
        product_image_url: product.image_url || null,
        product_variants: product.variants || [],
        target_type: target,
        target_chat_id: target === "group" ? selectedGroupId : null,
      },
    });
    setSending(false);

    if (data?.success) {
      const info = target === "users"
        ? `Envoyé à ${data.sent}/${data.total} utilisateurs`
        : "Publié dans le canal/groupe";
      toast.success(info);
      onOpenChange(false);
    } else {
      toast.error(data?.error || "Erreur lors de la publication");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Send size={18} className="text-primary" />
            Publier sur Telegram
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Preview */}
          <div className="rounded-xl border border-border bg-secondary/50 p-3 space-y-2">
            {product.image_url && (
              <img src={product.image_url} alt={product.name} className="w-full h-32 object-cover rounded-lg" />
            )}
            <p className="text-sm font-bold text-foreground">{product.name}</p>
            {product.description && (
              <p className="text-xs text-muted-foreground line-clamp-3">{product.description.replace(/\[.*?\]/g, "").slice(0, 200)}</p>
            )}
            {product.variants.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {product.variants.map((v, i) => (
                  <span key={i} className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                    {v.label} — {v.price.toFixed(2)} €
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs font-bold text-primary">{product.price.toFixed(2)} €</p>
            )}
          </div>

          {/* Target selection */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Envoyer à</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setTarget("users")}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all text-sm font-medium ${
                  target === "users"
                    ? "bg-primary/10 border-primary ring-1 ring-primary text-primary"
                    : "bg-secondary border-border text-muted-foreground hover:border-primary/40"
                }`}
              >
                <Users size={16} />
                Tous les utilisateurs
              </button>
              <button
                onClick={() => setTarget("group")}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all text-sm font-medium ${
                  target === "group"
                    ? "bg-primary/10 border-primary ring-1 ring-primary text-primary"
                    : "bg-secondary border-border text-muted-foreground hover:border-primary/40"
                }`}
              >
                <Hash size={16} />
                Canal / Groupe
              </button>
            </div>
          </div>

          {/* Group selection */}
          {target === "group" && (
            <div className="space-y-2">
              {loading ? (
                <div className="flex items-center justify-center py-4">
                  <Loader2 size={20} className="animate-spin text-muted-foreground" />
                </div>
              ) : groups.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">Aucun canal/groupe détecté</p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {groups.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => setSelectedGroupId(g.chat_id)}
                      className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all text-left ${
                        selectedGroupId === g.chat_id
                          ? "bg-primary/10 border-primary ring-1 ring-primary"
                          : "bg-secondary border-border hover:border-primary/40"
                      }`}
                    >
                      <Hash size={14} className="text-muted-foreground shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{g.title || `Chat ${g.chat_id}`}</p>
                        <p className="text-[10px] text-muted-foreground">{g.chat_type} · {g.member_count ?? "?"} membres</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button
            onClick={handlePublish}
            disabled={sending || (target === "group" && !selectedGroupId)}
            className="gap-2"
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            {sending ? "Envoi..." : "Publier"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default TelegramPublishDialog;
