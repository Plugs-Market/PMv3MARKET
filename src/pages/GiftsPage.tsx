import { optimizedStorageUrl } from "@/lib/supabaseImage";
import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "@/lib/router-compat";
import { ArrowLeft, Gift, Loader2, Coins, ShoppingCart, MessageCircle, Clock, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import PointsHistoryDialog from "@/components/PointsHistoryDialog";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";

import { supabase } from "@/integrations/supabase/client";
import { fetchPublicGifts } from "@/lib/commerce/commerce-public.functions";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import { toast } from "sonner";
import { giftsAction } from "@/lib/gifts/gifts.functions";

type PublicGift = {
  id: string;
  points_cost: number;
  product: { id: string; name: string; description: string | null; price: number; image_url: string | null } | null;
  variant: { id: string; label: string; price: number; promo_price: number | null } | null;
};

type MyRedemption = {
  id: string;
  gift_item_id: string;
  product_id: string;
  variant_id: string | null;
  product_name: string | null;
  variant_label: string | null;
  points_spent: number;
  status: string;
  claimed_at: string | null;
  created_at: string;
};

type HistoryItem = {
  kind: "earn" | "spend";
  id: string;
  date: string;
  points: number;
  label: string;
  variant_label?: string | null;
  status?: string;
  rule_key?: string;
  reference?: string | null;
};

const GiftsPage = () => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { user, refreshUser } = useAuth();
  const { refreshCart } = useCart();
  const [gifts, setGifts] = useState<PublicGift[]>([]);
  const [pending, setPending] = useState<MyRedemption[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const [claimDialog, setClaimDialog] = useState<MyRedemption | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);



  const call = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const data = await giftsAction({ data: { action, session_token: token, ...extra } });
    if (!data?.success) throw new Error(data?.error || "Erreur");
    return data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pub, mine] = await Promise.all([
        fetchPublicGifts(),
        user
          ? giftsAction({ data: { action: "my_redemptions", session_token: localStorage.getItem("plugs_market_token") } })
          : Promise.resolve({ success: true, redemptions: [] } as any),
      ]);
      const list = ((pub as unknown as PublicGift[]) || []) as PublicGift[];
      list.sort((a, b) => a.points_cost - b.points_cost);
      setGifts(list);
      setPending(((mine as any)?.redemptions || []) as MyRedemption[]);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const pendingForGift = (g: PublicGift): MyRedemption | undefined =>
    pending.find((r) => r.gift_item_id === g.id);

  const handleRedeem = async (g: PublicGift) => {
    if (!user) { toast.error("Connecte-toi pour échanger"); return; }
    if ((user.points_balance ?? 0) < g.points_cost) { toast.error("Solde de points insuffisant"); return; }
    if (!confirm(`Échanger ${g.points_cost} points contre « ${g.product?.name} » ?`)) return;
    setWorking(g.id);
    try {
      await call("redeem", { gift_item_id: g.id });
      toast.success("Points échangés — récupère ton cadeau quand tu veux");
      await Promise.all([refreshUser(), load()]);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setWorking(null);
    }
  };

  const handleClaimCart = async (r: MyRedemption) => {
    setWorking(r.id);
    try {
      await call("claim_to_cart", { redemption_id: r.id });
      toast.success("Cadeau ajouté gratuitement à ton panier");
      setClaimDialog(null);
      await Promise.all([refreshCart(), load()]);
      navigate("/cart");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setWorking(null);
    }
  };

  const handleClaimTicket = async (r: MyRedemption) => {
    setWorking(r.id);
    try {
      const d = await call("claim_via_ticket", { redemption_id: r.id });
      toast.success("Ticket de commande créé — l'équipe va te livrer ton cadeau");
      setClaimDialog(null);
      await load();
      if (d.order_id) navigate(`/?tab=contact&orders=1&ticket=${d.order_id}`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setWorking(null);
    }
  };

  const openHistory = () => setHistoryOpen(true);


  return (
    <>
      {/* Mini App Telegram : titre dans la bande des contrôles natifs */}
      <TelegramPageHeader title="Gifts" icon={<Gift className="text-primary shrink-0" size={18} />} />
      <div className="px-4 py-6 pb-24 max-w-2xl mx-auto">
      {!isTelegram && (
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Gift className="text-primary" size={24} />
          <h2 className="font-display text-2xl font-bold neon-text flex-1">Gifts</h2>
        </div>
      )}


      {user && (
        <div className="flex items-center gap-3 p-4 rounded-2xl bg-card card-neon-border mb-6">
          <Coins className="text-primary" size={22} />
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">Solde Points</p>
            <p className="text-xl font-bold text-foreground">{(user.points_balance ?? 0).toLocaleString("fr-FR")} pts</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            onClick={openHistory}
            aria-label="Historique des points"
            title="Historique des points"
          >
            <History size={20} className="text-primary" />
          </Button>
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
            const myPending = pendingForGift(g);
            const busy = working === g.id || (myPending && working === myPending.id);
            return (
              <div key={g.id} className="flex gap-3 p-3 rounded-2xl bg-card card-neon-border">
                {g.product?.image_url ? (
                  <img src={optimizedStorageUrl(g.product.image_url, { width: 160, quality: 72 })} alt={g.product.name} className="w-20 h-20 rounded-xl object-cover shrink-0" />
                ) : (
                  <div className="w-20 h-20 rounded-xl bg-muted shrink-0" />
                )}
                <div className="flex-1 min-w-0 flex flex-col">
                  <p className="font-semibold text-foreground truncate">{g.product?.name || "—"}</p>
                  {g.variant && <p className="text-xs text-muted-foreground truncate">{g.variant.label}</p>}
                  <p className="text-sm text-muted-foreground">Valeur : {price.toFixed(2)} €</p>
                  <div className="flex items-center justify-between mt-auto pt-2 gap-2">
                    <span className="text-primary font-bold text-lg">{g.points_cost.toLocaleString("fr-FR")} pts</span>
                    {myPending ? (
                      <Button
                        size="sm"
                        variant="default"
                        className="bg-gradient-to-r from-primary to-accent"
                        disabled={!!busy}
                        onClick={() => setClaimDialog(myPending)}
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <><Gift size={14} className="mr-1" /> Récupérer</>}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={!user || !canAfford || !!busy}
                        onClick={() => handleRedeem(g)}
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : canAfford ? "Échanger" : "Insuffisant"}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!claimDialog} onOpenChange={(v) => { if (!v) setClaimDialog(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Gift size={18} className="text-primary" />Récupérer ton cadeau</DialogTitle>
            <DialogDescription>
              {claimDialog?.product_name}
              {claimDialog?.variant_label ? ` — ${claimDialog.variant_label}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 pt-2">
            <Button
              className="w-full justify-start gap-3 h-auto py-3"
              variant="outline"
              disabled={!!working}
              onClick={() => claimDialog && handleClaimCart(claimDialog)}
            >
              <ShoppingCart size={18} className="text-primary shrink-0" />
              <div className="text-left flex-1">
                <p className="font-semibold text-sm">Ajouter à mon panier (gratuit)</p>
                <p className="text-xs text-muted-foreground whitespace-normal">Tu finalises la commande quand tu veux. Le cadeau reste réservé jusqu'à validation.</p>
              </div>
            </Button>
            <Button
              className="w-full justify-start gap-3 h-auto py-3"
              variant="outline"
              disabled={!!working}
              onClick={() => claimDialog && handleClaimTicket(claimDialog)}
            >
              <MessageCircle size={18} className="text-primary shrink-0" />
              <div className="text-left flex-1">
                <p className="font-semibold text-sm">Commander via ticket support</p>
                <p className="text-xs text-muted-foreground whitespace-normal">Création immédiate d'un ticket de commande interne avec l'équipe.</p>
              </div>
            </Button>
            <Button
              className="w-full justify-start gap-3 h-auto py-3"
              variant="ghost"
              disabled={!!working}
              onClick={() => setClaimDialog(null)}
            >
              <Clock size={18} className="text-muted-foreground shrink-0" />
              <div className="text-left flex-1">
                <p className="font-semibold text-sm">Continuer plus tard</p>
                <p className="text-xs text-muted-foreground whitespace-normal">Ton cadeau reste disponible dans tes Gifts.</p>
              </div>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <PointsHistoryDialog open={historyOpen} onOpenChange={setHistoryOpen} />
      </div>
    </>

  );
};

export default GiftsPage;
