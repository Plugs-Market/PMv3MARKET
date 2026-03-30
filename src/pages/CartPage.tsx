import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import BottomNav from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ArrowLeft, Trash2, Plus, Minus, ShoppingCart, Package, CreditCard, Loader2, Truck, MapPin } from "lucide-react";
import { toast } from "sonner";

interface ShippingMethod {
  id: string;
  title: string;
  description: string;
  price: number;
  delivery_time: string;
}

const CartPage = () => {
  const navigate = useNavigate();
  const { items, loading, removeFromCart, updateQuantity, clearCart, refreshCart } = useCart();
  const { user } = useAuth();
  const [checkingOut, setCheckingOut] = useState(false);
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([]);
  const [selectedShipping, setSelectedShipping] = useState<string | null>(null);
  const [loadingShipping, setLoadingShipping] = useState(false);
  const [shippingName, setShippingName] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [shippingCity, setShippingCity] = useState("");
  const [shippingPostalCode, setShippingPostalCode] = useState("");
  const [shippingCountry, setShippingCountry] = useState("France");

  // Check if cart has postal products
  const hasPostalProducts = items.some((item) => item.product_type && item.product_type !== "MEET-UP");

  // Fetch shipping methods when postal products are detected
  useEffect(() => {
    if (!hasPostalProducts) {
      setShippingMethods([]);
      setSelectedShipping(null);
      return;
    }
    const fetchShipping = async () => {
      setLoadingShipping(true);
      const { data } = await supabase
        .from("shipping_methods")
        .select("id, title, description, price, delivery_time")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });
      setShippingMethods(data || []);
      setLoadingShipping(false);
    };
    fetchShipping();
  }, [hasPostalProducts]);

  const selectedShippingMethod = shippingMethods.find((m) => m.id === selectedShipping);
  const shippingCost = selectedShippingMethod?.price ?? 0;
  const itemsTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const total = itemsTotal + (hasPostalProducts ? shippingCost : 0);
  const balance = user?.balance_eur ?? 0;
  const canAfford = balance >= total;
  const needsShipping = hasPostalProducts && !selectedShipping;
  const shippingAddressComplete = shippingName.trim() && shippingAddress.trim() && shippingCity.trim() && shippingPostalCode.trim() && shippingCountry.trim();
  const needsAddress = hasPostalProducts && !shippingAddressComplete;

  const handleCheckout = async () => {
    if (!user || !canAfford || items.length === 0) return;
    if (needsShipping) {
      toast.error("Veuillez sélectionner un mode de livraison");
      return;
    }
    if (needsAddress) {
      toast.error("Veuillez remplir votre adresse de livraison");
      return;
    }
    setCheckingOut(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("cart-api", {
        body: {
          action: "checkout",
          token,
          ...(hasPostalProducts && selectedShipping ? {
            shipping_method_id: selectedShipping,
            shipping_name: shippingName.trim(),
            shipping_address: shippingAddress.trim(),
            shipping_city: shippingCity.trim(),
            shipping_postal_code: shippingPostalCode.trim(),
            shipping_country: shippingCountry.trim(),
          } : {}),
        },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de l'achat");
        return;
      }
      toast.success("Commande validée ! 🎉");
      const stored = localStorage.getItem("plugs_market_user");
      if (stored) {
        try {
          const u = JSON.parse(stored);
          u.balance_eur = data.new_balance;
          localStorage.setItem("plugs_market_user", JSON.stringify(u));
          window.dispatchEvent(new Event("focus"));
        } catch {}
      }
      refreshCart();
      navigate("/orders");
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

          {/* Shipping Method Selector */}
          {hasPostalProducts && (
            <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
              <div className="flex items-center gap-2 mb-2">
                <Truck size={16} className="text-primary" />
                <span className="text-sm font-semibold text-foreground">Mode de livraison</span>
              </div>
              {loadingShipping ? (
                <p className="text-xs text-muted-foreground">Chargement...</p>
              ) : shippingMethods.length === 0 ? (
                <p className="text-xs text-destructive">Aucune méthode de livraison disponible</p>
              ) : (
                <RadioGroup
                  value={selectedShipping || ""}
                  onValueChange={(val) => setSelectedShipping(val)}
                  className="space-y-2"
                >
                  {shippingMethods.map((method) => (
                    <label
                      key={method.id}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                        selectedShipping === method.id
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-muted-foreground/30"
                      }`}
                    >
                      <RadioGroupItem value={method.id} className="mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-foreground">{method.title}</span>
                          <span className="text-sm font-bold text-primary">
                            {method.price === 0 ? "Gratuit" : `${method.price.toFixed(2)} €`}
                          </span>
                        </div>
                        {method.description && (
                          <p className="text-xs text-muted-foreground mt-0.5">{method.description}</p>
                        )}
                        {method.delivery_time && (
                          <p className="text-xs text-muted-foreground mt-0.5">⏱ {method.delivery_time}</p>
                        )}
                      </div>
                    </label>
                  ))}
                </RadioGroup>
              )}
              {needsShipping && (
                <p className="text-xs text-destructive">Veuillez sélectionner un mode de livraison</p>
              )}
            </div>
          )}

          {/* Shipping Address Form */}
          {hasPostalProducts && (
            <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
              <div className="flex items-center gap-2 mb-2">
                <MapPin size={16} className="text-primary" />
                <span className="text-sm font-semibold text-foreground">Adresse de livraison</span>
              </div>
              <div className="space-y-2">
                <div>
                  <Label htmlFor="shipping-name" className="text-xs text-muted-foreground">Nom complet</Label>
                  <Input id="shipping-name" placeholder="Jean Dupont" value={shippingName} onChange={(e) => setShippingName(e.target.value)} className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="shipping-address" className="text-xs text-muted-foreground">Adresse</Label>
                  <Input id="shipping-address" placeholder="12 rue de la Paix" value={shippingAddress} onChange={(e) => setShippingAddress(e.target.value)} className="mt-1" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="shipping-postal" className="text-xs text-muted-foreground">Code postal</Label>
                    <Input id="shipping-postal" placeholder="75001" value={shippingPostalCode} onChange={(e) => setShippingPostalCode(e.target.value)} className="mt-1" />
                  </div>
                  <div>
                    <Label htmlFor="shipping-city" className="text-xs text-muted-foreground">Ville</Label>
                    <Input id="shipping-city" placeholder="Paris" value={shippingCity} onChange={(e) => setShippingCity(e.target.value)} className="mt-1" />
                  </div>
                </div>
                <div>
                  <Label htmlFor="shipping-country" className="text-xs text-muted-foreground">Pays</Label>
                  <Input id="shipping-country" placeholder="France" value={shippingCountry} onChange={(e) => setShippingCountry(e.target.value)} className="mt-1" />
                </div>
              </div>
              {needsAddress && (
                <p className="text-xs text-destructive">Veuillez remplir tous les champs de l'adresse</p>
              )}
            </div>
          )}

          {/* Total + Balance */}
          <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-muted-foreground">Sous-total</span>
              <span className="text-sm text-foreground">{itemsTotal.toFixed(2)} €</span>
            </div>
            {hasPostalProducts && selectedShippingMethod && (
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-muted-foreground">Livraison</span>
                <span className="text-sm text-foreground">
                  {shippingCost === 0 ? "Gratuit" : `${shippingCost.toFixed(2)} €`}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-border pt-2">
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
            disabled={!canAfford || checkingOut || needsShipping || needsAddress}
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
