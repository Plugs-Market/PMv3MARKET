import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Gift, Loader2, Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

type PublicGift = {
  id: string;
  points_cost: number;
  product: { id: string; name: string; description: string | null; price: number; image_url: string | null } | null;
  variant: { id: string; label: string; price: number; promo_price: number | null } | null;
};

const GiftsPage = () => {
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const [gifts, setGifts] = useState<PublicGift[]>([]);
  const [loading, setLoading] = useState(true);
  const [redeeming, setRedeeming] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("gifts", { body: { action: "public_list" } });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      const list = (data.gifts || []) as PublicGift[];
      list.sort((a, b) => a.points_cost - b.points_cost);
      setGifts(list);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleRedeem = async (g: PublicGift) => {
    if (!user) { toast.error("Connecte-toi pour échanger"); return; }
    if ((user.points_balance ?? 0) < g.points_cost) { toast.error("Solde de points insuffisant"); return; }
    if (!confirm(`Échanger ${g.points_cost} points contre « ${g.product?.name} » ?`)) return;
    setRedeeming(g.id);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("gifts", {
        body: { action: "redeem", gift_item_id: g.id, session_token: token },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      toast.success("Cadeau échangé ! Notre équipe va te contacter.");
      refreshUser();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setRedeeming(null);
    }
  };

  return (
    <div className="px-4 py-6 pb-24 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Gift className="text-primary" size={24} />
        <h2 className="font-display text-2xl font-bold neon-text flex-1">Gifts</h2>
      </div>

      {user && (
        <div className="flex items-center gap-3 p-4 rounded-2xl bg-card card-neon-border mb-6">
          <Coins className="text-primary" size={22} />
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">Solde Points</p>
            <p className="text-xl font-bold text-foreground">{(user.points_balance ?? 0).toLocaleString("fr-FR")} pts</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : gifts.length === 0 ? (
        <p className="text-muted-foreground text-center py-12">Aucun cadeau disponible pour le moment.</p>
      ) : (
        <div className="space-y-3">
          {gifts.map((g) => {
            const price = g.variant ? (g.variant.promo_price ?? g.variant.price) : g.product?.price ?? 0;
            const canAfford = (user?.points_balance ?? 0) >= g.points_cost;
            return (
              <div key={g.id} className="flex gap-3 p-3 rounded-2xl bg-card card-neon-border">
                {g.product?.image_url ? (
                  <img src={g.product.image_url} alt={g.product.name} className="w-20 h-20 rounded-xl object-cover shrink-0" />
                ) : (
                  <div className="w-20 h-20 rounded-xl bg-muted shrink-0" />
                )}
                <div className="flex-1 min-w-0 flex flex-col">
                  <p className="font-semibold text-foreground truncate">{g.product?.name || "—"}</p>
                  {g.variant && <p className="text-xs text-muted-foreground truncate">{g.variant.label}</p>}
                  <p className="text-sm text-muted-foreground">Valeur : {price.toFixed(2)} €</p>
                  <div className="flex items-center justify-between mt-auto pt-2 gap-2">
                    <span className="text-primary font-bold text-lg">{g.points_cost.toLocaleString("fr-FR")} pts</span>
                    <Button
                      size="sm"
                      disabled={!user || !canAfford || redeeming === g.id}
                      onClick={() => handleRedeem(g)}
                    >
                      {redeeming === g.id ? <Loader2 size={14} className="animate-spin" /> : canAfford ? "Échanger" : "Insuffisant"}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default GiftsPage;
