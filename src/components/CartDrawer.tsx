import { optimizedStorageUrl } from "@/lib/supabaseImage";
import { useState, useEffect, useRef } from "react";
import { useNavigate } from "@/lib/router-compat";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { cartInvoke } from "@/lib/cart/cart-client";
import { usePaymentMethods, type PaymentMethodCode } from "@/hooks/usePaymentMethods";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ShoppingCart, Trash2, Plus, Minus, Package, CreditCard, Loader2, Truck, FileText, Tag, X, Check, Wallet, Bitcoin } from "lucide-react";
import { toast } from "sonner";
import CartCryptoPaymentDialog from "./CartCryptoPaymentDialog";

type CheckoutMethod = "balance" | PaymentMethodCode;

interface FormField {
  id: string;
  label: string;
  placeholder: string;
  type: "text" | "email" | "tel" | "number" | "textarea";
  required: boolean;
}

interface ShippingMethod {
  id: string;
  title: string;
  description: string;
  price: number;
  delivery_time: string;
  form_fields: FormField[];
}

interface CartDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CartDrawer = ({ open, onOpenChange }: CartDrawerProps) => {
  const navigate = useNavigate();
  const { items, loading, removeFromCart, updateQuantity, clearCart, refreshCart } = useCart();
  const { user } = useAuth();
  const { isEnabled, loading: pmLoading } = usePaymentMethods();
  const [checkingOut, setCheckingOut] = useState(false);
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([]);
  const [selectedShipping, setSelectedShipping] = useState<string | null>(null);
  const [loadingShipping, setLoadingShipping] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [couponCode, setCouponCode] = useState("");
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<CheckoutMethod | null>(null);
  const [cryptoDialog, setCryptoDialog] = useState<{ open: boolean; method: "btc" | "ltc" | "eth" | "ton"; orderId: string; amount: number } | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    id: string; code: string; discount_type: "percent" | "fixed";
    discount_value: number; scope: string; product_ids: string[];
  } | null>(null);

  const hasPostalProducts = items.some((item) => {
    const effective = item.selected_product_type || (item.product_type || "").split(",").map((s) => s.trim())[0];
    return effective === "ENVOIE POSTAL";
  });

  useEffect(() => {
    if (!hasPostalProducts) {
      setShippingMethods([]);
      setSelectedShipping(null);
      setFormValues({});
      return;
    }
    const fetchShipping = async () => {
      setLoadingShipping(true);
      const postalCatIds = Array.from(new Set(
        items
          .filter((it) => {
            const eff = it.selected_product_type || (it.product_type || "").split(",").map(s => s.trim())[0];
            return eff === "ENVOIE POSTAL";
          })
          .flatMap((it) => it.category_ids || [])
      ));

      const [{ data: methods }, csmRes] = await Promise.all([
        supabase
          .from("shipping_methods")
          .select("id, title, description, price, delivery_time, form_fields")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        postalCatIds.length > 0
          ? supabase
              .from("category_shipping_methods")
              .select("category_id, shipping_method_id")
              .in("category_id", postalCatIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      let allowedIntersect: Set<string> | null = null;
      if (postalCatIds.length > 0) {
        const byCat: Record<string, Set<string>> = {};
        for (const r of (csmRes.data || []) as any[]) {
          if (!byCat[r.category_id]) byCat[r.category_id] = new Set();
          byCat[r.category_id].add(r.shipping_method_id);
        }
        for (const cid of postalCatIds) {
          const set = byCat[cid];
          if (!set || set.size === 0) continue;
          const prev: Set<string> | null = allowedIntersect;
          const next = new Set<string>();
          if (prev) {
            prev.forEach((id) => { if (set.has(id)) next.add(id); });
          } else {
            set.forEach((id) => next.add(id));
          }
          allowedIntersect = next;
        }
      }

      const filtered = allowedIntersect
        ? ((methods || []) as unknown as ShippingMethod[]).filter((m) => allowedIntersect!.has(m.id))
        : ((methods || []) as unknown as ShippingMethod[]);
      setShippingMethods(filtered);
      setLoadingShipping(false);
    };
    fetchShipping();
  }, [hasPostalProducts, items]);

  useEffect(() => {
    setFormValues({});
  }, [selectedShipping]);

  const selectedShippingMethod = shippingMethods.find((m) => m.id === selectedShipping);
  const shippingCost = selectedShippingMethod?.price ?? 0;
  const itemsTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);

  let discount = 0;
  if (appliedCoupon) {
    let discountBase = itemsTotal;
    if (appliedCoupon.scope === "products" && appliedCoupon.product_ids.length > 0) {
      discountBase = items
        .filter((item) => appliedCoupon.product_ids.includes(item.product_id))
        .reduce((sum, item) => sum + item.price * item.quantity, 0);
    }
    if (appliedCoupon.discount_type === "percent") {
      discount = discountBase * (appliedCoupon.discount_value / 100);
    } else {
      discount = Math.min(appliedCoupon.discount_value, discountBase);
    }
    discount = Math.round(discount * 100) / 100;
  }

  const total = Math.max(0, itemsTotal + (hasPostalProducts ? shippingCost : 0) - discount);
  const balance = user?.balance_eur ?? 0;
  const balanceCanAfford = balance >= total;
  const needsShipping = hasPostalProducts && !selectedShipping;

  // Available payment methods: balance (if affordable) + admin-enabled methods
  const availableMethods: { code: CheckoutMethod; label: string; icon: typeof Wallet; hint?: string }[] = [];
  if (balanceCanAfford) availableMethods.push({ code: "balance", label: "Mon solde", icon: Wallet, hint: `${balance.toFixed(2)} € disponibles` });
  if (isEnabled("btc")) availableMethods.push({ code: "btc", label: "Bitcoin (BTC)", icon: Bitcoin });
  if (isEnabled("ltc")) availableMethods.push({ code: "ltc", label: "Litecoin (LTC)", icon: Bitcoin });
  if (isEnabled("eth")) availableMethods.push({ code: "eth", label: "Ethereum (ETH)", icon: Bitcoin });
  if (isEnabled("ton")) availableMethods.push({ code: "ton", label: "Toncoin (TON)", icon: Bitcoin });
  if (isEnabled("pcs")) availableMethods.push({ code: "pcs", label: "Coupon PCS", icon: CreditCard, hint: "Validation manuelle" });

  // Auto-select first available if none selected
  useEffect(() => {
    if (!selectedPaymentMethod && availableMethods.length > 0) {
      setSelectedPaymentMethod(availableMethods[0].code);
    } else if (selectedPaymentMethod && !availableMethods.some(m => m.code === selectedPaymentMethod)) {
      setSelectedPaymentMethod(availableMethods[0]?.code ?? null);
    }
  }, [availableMethods.map(m => m.code).join(","), selectedPaymentMethod]);

  const currentFormFields: FormField[] = selectedShippingMethod?.form_fields && Array.isArray(selectedShippingMethod.form_fields)
    ? selectedShippingMethod.form_fields
    : [];

  const requiredFieldsFilled = currentFormFields
    .filter(f => f.required)
    .every(f => (formValues[f.id] || "").trim().length > 0);

  const needsFormData = hasPostalProducts && currentFormFields.length > 0 && !requiredFieldsFilled;

  const handleValidateCoupon = async () => {
    if (!couponCode.trim()) return;
    setValidatingCoupon(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await cartInvoke({
        body: { action: "validate_coupon", token, coupon_code: couponCode.trim() },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Code invalide");
        setAppliedCoupon(null);
      } else {
        setAppliedCoupon(data.coupon);
        toast.success(`Coupon ${data.coupon.code} appliqué ! 🎉`);
      }
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setValidatingCoupon(false);
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponCode("");
  };

  const checkoutDone = useRef(false);

  const handleCheckout = async () => {
    if (checkingOut || checkoutDone.current) return;
    if (!user || items.length === 0 || !selectedPaymentMethod) return;
    if (selectedPaymentMethod === "balance" && !balanceCanAfford) return;
    if (needsShipping) { toast.error("Veuillez sélectionner un mode de livraison"); return; }
    if (needsFormData) { toast.error("Veuillez remplir les informations de livraison"); return; }

    setCheckingOut(true);
    checkoutDone.current = true;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const shippingInfo: Record<string, string> = {};
      for (const field of currentFormFields) {
        shippingInfo[field.label] = (formValues[field.id] || "").trim();
      }

      const { data, error } = await cartInvoke({
        body: {
          action: "checkout",
          token,
          payment_method: selectedPaymentMethod,
          ...(hasPostalProducts && selectedShipping ? { shipping_method_id: selectedShipping, shipping_info: shippingInfo } : {}),
          ...(appliedCoupon ? { coupon_code: appliedCoupon.code } : {}),
        },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de l'achat");
        checkoutDone.current = false;
        return;
      }

      const method = data.payment_method as CheckoutMethod;

      if (method === "balance") {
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
        onOpenChange(false);
        navigate("/?tab=contact&orders=1", { replace: true });
      } else if (method === "pcs") {
        toast.success("Commande créée ! Envoyez vos codes PCS dans le ticket.");
        refreshCart();
        onOpenChange(false);
        navigate("/?tab=contact&orders=1", { replace: true });
      } else {
        // Crypto: open payment dialog
        refreshCart();
        setCryptoDialog({ open: true, method: method as "btc" | "ltc" | "eth" | "ton", orderId: data.order_id, amount: data.order_total });
      }
    } catch {
      toast.error("Erreur de connexion");
      checkoutDone.current = false;
    } finally {
      setCheckingOut(false);
      // allow re-checkout if crypto dialog flow
      setTimeout(() => { checkoutDone.current = false; }, 1000);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="h-[85vh] rounded-t-2xl border-t border-border bg-background p-0 flex flex-col">
        <SheetHeader className="px-4 pt-4 pb-2 border-b border-border flex-shrink-0">
          <div className="flex items-center justify-between">
            <SheetTitle className="font-display font-bold text-foreground flex items-center gap-2">
              <ShoppingCart size={18} className="text-primary" />
              Panier
            </SheetTitle>
            {items.length > 0 && (
              <Button variant="ghost" size="sm" className="text-destructive text-xs" onClick={() => clearCart()}>
                Vider
              </Button>
            )}
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <p className="text-muted-foreground">Chargement...</p>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-4">
              <ShoppingCart size={48} className="text-muted-foreground" />
              <p className="text-muted-foreground">Votre panier est vide</p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div key={item.id} className="flex gap-3 p-3 rounded-xl bg-card border border-border">
                  <div
                    className="w-14 h-14 rounded-lg overflow-hidden bg-secondary flex-shrink-0 cursor-pointer"
                    onClick={() => { onOpenChange(false); navigate(`/product/${item.product_id}`); }}
                  >
                    {item.product_image ? (
                      <img src={optimizedStorageUrl(item.product_image, { width: 160, quality: 72 })} alt={item.product_name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Package size={18} className="text-muted-foreground" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-foreground truncate">{item.product_name}</p>
                    {item.variant_label && (
                      <p className="text-xs text-muted-foreground">{item.variant_label}</p>
                    )}
                    {item.selected_product_type && (
                      <p className="text-[10px] uppercase font-bold text-primary tracking-wide">
                        {item.selected_product_type}
                      </p>
                    )}
                    <p className="text-sm font-bold text-primary">{(item.price * item.quantity).toFixed(2)} €</p>
                  </div>
                  <div className="flex flex-col items-end justify-between">
                    <button onClick={() => removeFromCart(item.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                      <Trash2 size={14} />
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => item.quantity > 1 ? updateQuantity(item.id, item.quantity - 1) : removeFromCart(item.id)}
                        className="w-6 h-6 rounded-full bg-secondary flex items-center justify-center text-foreground hover:bg-primary/20 transition-colors"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="text-xs font-medium text-foreground w-4 text-center">{item.quantity}</span>
                      <button
                        onClick={() => updateQuantity(item.id, item.quantity + 1)}
                        className="w-6 h-6 rounded-full bg-secondary flex items-center justify-center text-foreground hover:bg-primary/20 transition-colors"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {/* Shipping */}
              {hasPostalProducts && (
                <div className="p-3 rounded-xl bg-card border border-border space-y-2">
                  <div className="flex items-center gap-2">
                    <Truck size={14} className="text-primary" />
                    <span className="text-xs font-semibold text-foreground">Mode de livraison</span>
                  </div>
                  {loadingShipping ? (
                    <p className="text-xs text-muted-foreground">Chargement...</p>
                  ) : shippingMethods.length === 0 ? (
                    <p className="text-xs text-destructive">Aucune méthode disponible</p>
                  ) : (
                    <RadioGroup value={selectedShipping || ""} onValueChange={setSelectedShipping} className="space-y-1.5">
                      {shippingMethods.map((method) => (
                        <label
                          key={method.id}
                          className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition-all text-xs ${
                            selectedShipping === method.id ? "border-primary bg-primary/5" : "border-border"
                          }`}
                        >
                          <RadioGroupItem value={method.id} className="mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-foreground">{method.title}</span>
                              <span className="font-bold text-primary">
                                {method.price === 0 ? "Gratuit" : `${method.price.toFixed(2)} €`}
                              </span>
                            </div>
                            {method.delivery_time && <p className="text-muted-foreground mt-0.5">⏱ {method.delivery_time}</p>}
                          </div>
                        </label>
                      ))}
                    </RadioGroup>
                  )}
                </div>
              )}

              {/* Shipping form fields */}
              {hasPostalProducts && selectedShippingMethod && currentFormFields.length > 0 && (
                <div className="p-3 rounded-xl bg-card border border-border space-y-2">
                  <div className="flex items-center gap-2">
                    <FileText size={14} className="text-primary" />
                    <span className="text-xs font-semibold text-foreground">Informations de livraison</span>
                  </div>
                  {currentFormFields.map((field) => (
                    <div key={field.id}>
                      <Label htmlFor={`cd-${field.id}`} className="text-xs text-muted-foreground">
                        {field.label}{field.required && " *"}
                      </Label>
                      {field.type === "textarea" ? (
                        <Textarea
                          id={`cd-${field.id}`}
                          placeholder={field.placeholder}
                          value={formValues[field.id] || ""}
                          onChange={(e) => setFormValues(v => ({ ...v, [field.id]: e.target.value }))}
                          className="mt-1"
                          rows={2}
                        />
                      ) : (
                        <Input
                          id={`cd-${field.id}`}
                          type={field.type}
                          placeholder={field.placeholder}
                          value={formValues[field.id] || ""}
                          onChange={(e) => setFormValues(v => ({ ...v, [field.id]: e.target.value }))}
                          className="mt-1"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Coupon */}
              <div className="p-3 rounded-xl bg-card border border-border space-y-2">
                <div className="flex items-center gap-2">
                  <Tag size={14} className="text-primary" />
                  <span className="text-xs font-semibold text-foreground">Code promo</span>
                </div>
                {appliedCoupon ? (
                  <div className="flex items-center justify-between p-2 rounded-lg bg-primary/10 border border-primary/30">
                    <div className="flex items-center gap-2">
                      <Check size={12} className="text-primary" />
                      <span className="text-xs font-mono font-bold text-primary">{appliedCoupon.code}</span>
                      <span className="text-[10px] text-muted-foreground">
                        (-{appliedCoupon.discount_type === "percent" ? `${appliedCoupon.discount_value}%` : `${appliedCoupon.discount_value}€`})
                      </span>
                    </div>
                    <button onClick={removeCoupon} className="text-muted-foreground hover:text-destructive">
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Input
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="Code..."
                      className="font-mono flex-1 text-xs"
                      onKeyDown={(e) => { if (e.key === "Enter") handleValidateCoupon(); }}
                    />
                    <Button variant="outline" size="sm" onClick={handleValidateCoupon} disabled={!couponCode.trim() || validatingCoupon} className="shrink-0 text-xs">
                      {validatingCoupon ? <Loader2 size={12} className="animate-spin" /> : "OK"}
                    </Button>
                  </div>
                )}
              </div>

              {/* Totals */}
              <div className="p-3 rounded-xl bg-card border border-border space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Sous-total</span>
                  <span className="text-foreground">{itemsTotal.toFixed(2)} €</span>
                </div>
                {hasPostalProducts && selectedShippingMethod && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Livraison</span>
                    <span className="text-foreground">{shippingCost === 0 ? "Gratuit" : `${shippingCost.toFixed(2)} €`}</span>
                  </div>
                )}
                {discount > 0 && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-primary">Réduction</span>
                    <span className="font-semibold text-primary">-{discount.toFixed(2)} €</span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="text-xs text-muted-foreground">Total</span>
                  <span className="text-base font-bold text-primary">{total.toFixed(2)} €</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Solde</span>
                  <span className={`font-semibold ${balanceCanAfford ? "text-foreground" : "text-destructive"}`}>
                    {Number(balance).toFixed(2)} €
                  </span>
                </div>
              </div>

              {/* Payment method selector */}
              <div className="p-3 rounded-xl bg-card border border-border space-y-2">
                <div className="flex items-center gap-2">
                  <CreditCard size={14} className="text-primary" />
                  <span className="text-xs font-semibold text-foreground">Mode de paiement</span>
                </div>
                {pmLoading ? (
                  <div className="flex items-center justify-center py-2">
                    <Loader2 size={14} className="animate-spin text-muted-foreground" />
                  </div>
                ) : availableMethods.length === 0 ? (
                  <p className="text-xs text-destructive">Aucun mode de paiement disponible</p>
                ) : (
                  <RadioGroup
                    value={selectedPaymentMethod || ""}
                    onValueChange={(v) => setSelectedPaymentMethod(v as CheckoutMethod)}
                    className="space-y-1.5"
                  >
                    {availableMethods.map((m) => {
                      const Icon = m.icon;
                      return (
                        <label
                          key={m.code}
                          className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all text-xs ${
                            selectedPaymentMethod === m.code ? "border-primary bg-primary/5" : "border-border"
                          }`}
                        >
                          <RadioGroupItem value={m.code} />
                          <Icon size={14} className="text-primary" />
                          <span className="font-medium text-foreground flex-1">{m.label}</span>
                          {m.hint && <span className="text-[10px] text-muted-foreground">{m.hint}</span>}
                        </label>
                      );
                    })}
                  </RadioGroup>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Checkout button fixed at bottom */}
        {items.length > 0 && (
          <div className="flex-shrink-0 px-4 py-3 border-t border-border">
            <Button
              className="w-full gap-2"
              size="lg"
              disabled={!selectedPaymentMethod || checkingOut || needsShipping || needsFormData || availableMethods.length === 0}
              onClick={handleCheckout}
            >
              {checkingOut ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
              {checkingOut ? "Traitement..." : `Payer ${total.toFixed(2)} €`}
            </Button>
          </div>
        )}
      </SheetContent>

      {cryptoDialog && (
        <CartCryptoPaymentDialog
          open={cryptoDialog.open}
          onOpenChange={(v) => {
            if (!v) {
              setCryptoDialog(null);
              onOpenChange(false);
            }
          }}
          method={cryptoDialog.method}
          orderId={cryptoDialog.orderId}
          amountEur={cryptoDialog.amount}
        />
      )}
    </Sheet>
  );
};

export default CartDrawer;
