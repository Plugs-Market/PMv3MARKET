import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Edit2, Tag, Percent, DollarSign, Loader2 } from "lucide-react";
import { toast } from "sonner";

interface Coupon {
  id: string;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  usage_limit: "single" | "unlimited";
  scope: "cart" | "products";
  product_ids: string[];
  is_active: boolean;
  uses_count: number;
  created_at: string;
}

interface Product {
  id: string;
  name: string;
}

const AdminCoupons = ({ isReadOnly = false }: { isReadOnly?: boolean }) => {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);

  // Form state
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"percent" | "fixed">("percent");
  const [discountValue, setDiscountValue] = useState("");
  const [usageLimit, setUsageLimit] = useState<"single" | "unlimited">("unlimited");
  const [scope, setScope] = useState<"cart" | "products">("cart");
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);

  const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action, session_token: token, ...extra },
    });
    if (error || data?.error) {
      toast.error(data?.error || "Erreur");
      return null;
    }
    return data;
  };

  const fetchCoupons = async () => {
    setLoading(true);
    const data = await callAdmin("list_coupons");
    if (data?.coupons) setCoupons(data.coupons);
    setLoading(false);
  };

  const fetchProducts = async () => {
    const data = await callAdmin("list_products_simple");
    if (data?.products) setProducts(data.products);
  };

  useEffect(() => {
    fetchCoupons();
    fetchProducts();
  }, []);

  const resetForm = () => {
    setCode("");
    setDiscountType("percent");
    setDiscountValue("");
    setUsageLimit("unlimited");
    setScope("cart");
    setSelectedProducts([]);
    setIsActive(true);
    setEditingCoupon(null);
  };

  const openCreate = () => {
    resetForm();
    setShowModal(true);
  };

  const openEdit = (coupon: Coupon) => {
    setEditingCoupon(coupon);
    setCode(coupon.code);
    setDiscountType(coupon.discount_type);
    setDiscountValue(String(coupon.discount_value));
    setUsageLimit(coupon.usage_limit);
    setScope(coupon.scope);
    setSelectedProducts(coupon.product_ids || []);
    setIsActive(coupon.is_active);
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!code.trim() || !discountValue || Number(discountValue) <= 0) {
      toast.error("Veuillez remplir tous les champs");
      return;
    }
    if (discountType === "percent" && Number(discountValue) > 100) {
      toast.error("Le pourcentage ne peut pas dépasser 100%");
      return;
    }
    if (scope === "products" && selectedProducts.length === 0) {
      toast.error("Sélectionnez au moins un produit");
      return;
    }
    setSaving(true);
    const payload = {
      code: code.trim().toUpperCase(),
      discount_type: discountType,
      discount_value: Number(discountValue),
      usage_limit: usageLimit,
      scope,
      product_ids: scope === "products" ? selectedProducts : [],
      is_active: isActive,
    };
    const action = editingCoupon ? "update_coupon" : "create_coupon";
    const extra = editingCoupon ? { coupon_id: editingCoupon.id, ...payload } : payload;
    const result = await callAdmin(action, extra);
    setSaving(false);
    if (result) {
      toast.success(editingCoupon ? "Coupon modifié" : "Coupon créé");
      setShowModal(false);
      fetchCoupons();
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Supprimer ce coupon ?")) return;
    const result = await callAdmin("delete_coupon", { coupon_id: id });
    if (result) {
      toast.success("Coupon supprimé");
      fetchCoupons();
    }
  };

  const toggleProduct = (productId: string) => {
    setSelectedProducts((prev) =>
      prev.includes(productId) ? prev.filter((p) => p !== productId) : [...prev, productId]
    );
  };

  return (
    <div className="space-y-4">
      {!isReadOnly && (
        <Button className="w-full gap-2" onClick={openCreate}>
          <Plus size={16} /> Créer un coupon
        </Button>
      )}

      {loading ? (
        <p className="text-center text-muted-foreground py-8">Chargement...</p>
      ) : coupons.length === 0 ? (
        <p className="text-center text-muted-foreground py-8">Aucun coupon</p>
      ) : (
        <div className="space-y-2">
          {coupons.map((coupon) => (
            <div
              key={coupon.id}
              className="p-4 rounded-xl bg-card border border-border space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Tag size={16} className="text-primary" />
                  <span className="font-mono font-bold text-foreground">{coupon.code}</span>
                  {!coupon.is_active && (
                    <span className="text-xs bg-destructive/20 text-destructive px-2 py-0.5 rounded-full">Inactif</span>
                  )}
                </div>
                {!isReadOnly && (
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(coupon)}>
                      <Edit2 size={14} />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDelete(coupon.id)}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="bg-primary/10 text-primary px-2 py-1 rounded-full flex items-center gap-1">
                  {coupon.discount_type === "percent" ? <Percent size={10} /> : <DollarSign size={10} />}
                  {coupon.discount_type === "percent" ? `${coupon.discount_value}%` : `${coupon.discount_value}€`}
                </span>
                <span className="bg-secondary text-foreground px-2 py-1 rounded-full">
                  {coupon.usage_limit === "single" ? "1x / utilisateur" : "Illimité"}
                </span>
                <span className="bg-secondary text-foreground px-2 py-1 rounded-full">
                  {coupon.scope === "cart" ? "Tout le panier" : `${coupon.product_ids?.length || 0} produit(s)`}
                </span>
                <span className="bg-secondary text-muted-foreground px-2 py-1 rounded-full">
                  {coupon.uses_count} utilisation(s)
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create/Edit Modal */}
      <Dialog open={showModal} onOpenChange={(open) => { if (!open) setShowModal(false); }}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingCoupon ? "Modifier le coupon" : "Nouveau coupon"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs text-muted-foreground">Code promo</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="EX: PROMO20"
                className="mt-1 font-mono"
                disabled={isReadOnly}
              />
            </div>

            <div>
              <Label className="text-xs text-muted-foreground">Type de réduction</Label>
              <RadioGroup
                value={discountType}
                onValueChange={(v) => setDiscountType(v as "percent" | "fixed")}
                className="flex gap-4 mt-2"
                disabled={isReadOnly}
              >
                <label className="flex items-center gap-2 cursor-pointer">
                  <RadioGroupItem value="percent" />
                  <span className="text-sm text-foreground">Pourcentage (%)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <RadioGroupItem value="fixed" />
                  <span className="text-sm text-foreground">Montant fixe (€)</span>
                </label>
              </RadioGroup>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground">
                Valeur {discountType === "percent" ? "(%)" : "(€)"}
              </Label>
              <Input
                type="number"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder={discountType === "percent" ? "20" : "5.00"}
                className="mt-1"
                min="0"
                max={discountType === "percent" ? "100" : undefined}
                step={discountType === "percent" ? "1" : "0.01"}
                disabled={isReadOnly}
              />
            </div>

            <div>
              <Label className="text-xs text-muted-foreground">Utilisation</Label>
              <Select value={usageLimit} onValueChange={(v) => setUsageLimit(v as "single" | "unlimited")} disabled={isReadOnly}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="single">1 fois par utilisateur</SelectItem>
                  <SelectItem value="unlimited">Illimité</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground">Applicable sur</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as "cart" | "products")} disabled={isReadOnly}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cart">Tout le panier</SelectItem>
                  <SelectItem value="products">Produits spécifiques</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {scope === "products" && (
              <div>
                <Label className="text-xs text-muted-foreground mb-2 block">Sélectionner les produits</Label>
                <div className="max-h-40 overflow-y-auto space-y-1 border border-border rounded-lg p-2">
                  {products.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Aucun produit</p>
                  ) : (
                    products.map((p) => (
                      <label
                        key={p.id}
                        className={`flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-all text-sm ${
                          selectedProducts.includes(p.id)
                            ? "bg-primary/10 border border-primary/30"
                            : "hover:bg-secondary"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selectedProducts.includes(p.id)}
                          onChange={() => toggleProduct(p.id)}
                          className="rounded"
                          disabled={isReadOnly}
                        />
                        <span className="text-foreground truncate">{p.name}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Actif</Label>
              <Switch checked={isActive} onCheckedChange={setIsActive} disabled={isReadOnly} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowModal(false)}>Annuler</Button>
            {!isReadOnly && (
              <Button onClick={handleSave} disabled={saving}>
                {saving && <Loader2 size={14} className="animate-spin mr-1" />}
                {editingCoupon ? "Modifier" : "Créer"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminCoupons;
