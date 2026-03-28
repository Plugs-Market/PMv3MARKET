import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import BottomNav from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Trash2, Plus, Minus, ShoppingCart, Package, CreditCard, Loader2 } from "lucide-react";
import { toast } from "sonner";

const CartPage = () => {
  const navigate = useNavigate();
  const { items, loading, removeFromCart, updateQuantity, clearCart, refreshCart } = useCart();
  const { user } = useAuth();
  const [checkingOut, setCheckingOut] = useState(false);

  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const balance = user?.balance_eur ?? 0;
  const canAfford = balance >= total;

  const handleCheckout = async () => {
    if (!user || !canAfford || items.length === 0) return;
    setCheckingOut(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("cart-api", {
        body: { action: "checkout", token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de l'achat");
        return;
      }
      toast.success("Commande validée ! 🎉");
      // Update local user balance
      const stored = localStorage.getItem("plugs_market_user");
      if (stored) {
        try {
          const u = JSON.parse(stored);
          u.balance_eur = data.new_balance;
          localStorage.setItem("plugs_market_user", JSON.stringify(u));
        } catch {}
      }
      refreshCart();
      // Force page refresh to update user context
      window.dispatchEvent(new Event("focus"));
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setCheckingOut(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 pb-24">
        <ShoppingCart size={48} className="text-muted-foreground" />
        <p className="text-muted-foreground">Connectez-vous pour voir votre panier</p>
        <Button variant="outline" onClick={() => navigate("/")}>Retour</Button>
        <BottomNav activeTab="menu" onTabChange={() => navigate("/")} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-background/80 backdrop-blur-md border-b border-border px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft size={20} />
          </Button>
          <h1 className="font-display font-bold text-foreground">Panier</h1>
        </div>
        {items.length > 0 && (
          <Button variant="ghost" size="sm" className="text-destructive text-xs" onClick={() => clearCart()}>
            Vider
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <p className="text-muted-foreground">Chargement...</p>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <ShoppingCart size={48} className="text-muted-foreground" />
          <p className="text-muted-foreground">Votre panier est vide</p>
          <Button variant="outline" onClick={() => navigate("/")}>Parcourir le menu</Button>
        </div>
      ) : (
        <div className="px-4 py-4 space-y-3">
          {items.map((item) => (
            <div key={item.id} className="flex gap-3 p-3 rounded-xl bg-card border border-border">
              <div
                className="w-16 h-16 rounded-lg overflow-hidden bg-secondary flex-shrink-0 cursor-pointer"
                onClick={() => navigate(`/product/${item.product_id}`)}
              >
                {item.product_image ? (
                  <img src={item.product_image} alt={item.product_name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Package size={20} className="text-muted-foreground" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-sm font-semibold text-foreground truncate">{item.product_name}</p>
                {item.variant_label && (
                  <p className="text-xs text-muted-foreground">{item.variant_label}</p>
                )}
                <p className="text-sm font-bold text-primary">{(item.price * item.quantity).toFixed(2)} €</p>
              </div>

              <div className="flex flex-col items-end justify-between">
                <button onClick={() => removeFromCart(item.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                  <Trash2 size={16} />
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => item.quantity > 1 ? updateQuantity(item.id, item.quantity - 1) : removeFromCart(item.id)}
                    className="w-7 h-7 rounded-full bg-secondary flex items-center justify-center text-foreground hover:bg-primary/20 transition-colors"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="text-sm font-medium text-foreground w-5 text-center">{item.quantity}</span>
                  <button
                    onClick={() => updateQuantity(item.id, item.quantity + 1)}
                    className="w-7 h-7 rounded-full bg-secondary flex items-center justify-center text-foreground hover:bg-primary/20 transition-colors"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {/* Total + Balance */}
          <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-muted-foreground">Total</span>
              <span className="text-lg font-bold text-primary">{total.toFixed(2)} €</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Votre solde</span>
              <span className={`text-sm font-semibold ${canAfford ? "text-foreground" : "text-destructive"}`}>
                {Number(balance).toFixed(2)} €
              </span>
            </div>
            {!canAfford && (
              <p className="text-xs text-destructive">Solde insuffisant pour cette commande</p>
            )}
          </div>

          {/* Checkout button */}
          <Button
            className="w-full gap-2 mt-2"
            size="lg"
            disabled={!canAfford || checkingOut}
            onClick={handleCheckout}
          >
            {checkingOut ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <CreditCard size={18} />
            )}
            {checkingOut ? "Traitement..." : `Payer ${total.toFixed(2)} €`}
          </Button>
        </div>
      )}

      <BottomNav activeTab="menu" onTabChange={() => navigate("/")} />
    </div>
  );
};

export default CartPage;
