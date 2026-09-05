import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useShopData } from "@/hooks/useShopData";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Store, ArrowLeft, Plus, Trash2, Edit2, FolderTree, ChevronDown, ChevronUp, Package, GripVertical, Truck, Tag, CreditCard, Headset, Settings, Link2, ImageIcon, FolderOpen, X, Share2, MoreVertical, Wallet } from "lucide-react";
import { useDragReorder } from "@/hooks/useDragReorder";
import { toast } from "sonner";
import AdminProductsSection from "@/components/AdminProductsSection";
import AdminShipping from "@/components/AdminShipping";
import AdminCoupons from "@/components/AdminCoupons";
import AdminRechargeCoupons from "@/components/AdminRechargeCoupons";
import AdminPaymentMethods from "@/components/AdminPaymentMethods";
import AdminTelegramContactLinks from "@/components/AdminTelegramContactLinks";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import { compressImage } from "@/lib/imageCompression";
import { scrollToPageTop } from "@/lib/scroll";
import { shopInvoke } from "@/lib/shop/shop-admin-client";

const AdminShop = ({ onBack, onNavigate }: { onBack: () => void; onNavigate?: (tab: string) => void;}) => {
  const { user } = useAuth();
  const { categories, farms, products, loading, refetch } = useShopData();
  const [activeSection, setActiveSection] = useState<"home" | "settings" | "shipping" | "coupons" | "recharge_coupons" | "payments" | "contacts">(
    () => {
      const saved = localStorage.getItem("admin_shop_section");
      return saved === "payments" || saved === "settings" ? saved : "home";
    },
  );

  if (user?.grade !== "Admin") return null;

  const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
      body: { action, session_token: token, ...extra },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return false;
    }
    return true;
  };

  const goToSection = (section: typeof activeSection) => {
    setActiveSection(section);
    if (section === "payments" || section === "settings") localStorage.setItem("admin_shop_section", section);
    else localStorage.removeItem("admin_shop_section");
    scrollToPageTop();
  };

  const shopWidgets: WidgetItem[] = [
    { id: "products", label: "Produits", description: "Gérer les produits, menus et stocks", icon: Package, onClick: () => onNavigate?.("products") },
    { id: "support", label: "Service Client", description: "Commandes & tickets clients", icon: Headset, onClick: () => onNavigate?.("support") },
    { id: "settings", label: "Paramètres", description: "Shipping, coupons, modes de paiement, liens de contact", icon: Settings, onClick: () => goToSection("settings") },
  ];

  const settingsWidgets: WidgetItem[] = [
    { id: "shipping", label: "Shipping", description: "Méthodes de livraison", icon: Truck, onClick: () => goToSection("shipping") },
    { id: "coupons", label: "Coupons / Promos", description: "Gérer les codes promotionnels", icon: Tag, onClick: () => goToSection("coupons") },
    { id: "recharge_coupons", label: "Coupons Rechargement", description: "Codes à usage unique pour créditer un solde", icon: Wallet, onClick: () => goToSection("recharge_coupons") },
    { id: "payments", label: "Modes de paiement", description: "Activer / désactiver BTC, LTC, ETH, PCS", icon: CreditCard, onClick: () => goToSection("payments") },
    { id: "contacts", label: "Liens de contact", description: "Commander via — liens par catégorie", icon: Link2, onClick: () => goToSection("contacts") },
    { id: "reseller", label: "API Reseller", description: "Revendre ton catalogue à d'autres boutiques", icon: Share2, onClick: () => onNavigate?.("reseller") },

  ];

  const goBackToHome = () => goToSection("home");
  const goBackToSettings = () => goToSection("settings");

  if (activeSection === "home") {
    return (
      <AdminFixedPage
        header={
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Store className="text-primary" size={24} />
            <h2 className="font-display text-xl font-bold neon-text">Gestion Boutique</h2>
          </div>
        }
      >
        <DraggableWidgetGrid items={shopWidgets} storageKey="admin_shop_order" />
      </AdminFixedPage>
    );
  }

  if (activeSection === "settings") {
    return (
      <AdminFixedPage
        header={
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={goBackToHome} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Settings className="text-primary" size={24} />
            <h2 className="font-display text-xl font-bold neon-text">Paramètres</h2>
          </div>
        }
      >
        <DraggableWidgetGrid items={settingsWidgets} storageKey="admin_shop_settings_order" />
      </AdminFixedPage>
    );
  }

  if (activeSection === "payments") {
    return <AdminPaymentMethods onBack={goBackToSettings} onNavigate={onNavigate} />;
  }

  if (activeSection === "contacts") {
    return <AdminTelegramContactLinks onBack={goBackToSettings} />;
  }

  return (
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={goBackToSettings} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Store className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">
            {activeSection === "shipping" && "Shipping"}
            {activeSection === "coupons" && "Coupons / Promos"}
            {activeSection === "recharge_coupons" && "Coupons Rechargement"}
          </h2>
        </div>
      }
    >
      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : activeSection === "shipping" ? (
        <AdminShipping />
      ) : activeSection === "coupons" ? (
        <AdminCoupons />
      ) : activeSection === "recharge_coupons" ? (
        <AdminRechargeCoupons />
      ) : null}
    </AdminFixedPage>
  );
};


// --- Categories Section ---
interface CatSectionProps {
  categories: { id: string; name: string; image_url?: string | null; subcategories: { id: string; name: string }[]; shipping_method_ids?: string[] }[];
  onAdd: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onAddSub: (categoryId: string, name: string) => void;
  onDeleteSub: (id: string) => void;
  onReorderCats: (ids: string[]) => void;
  onReorderSubs: (ids: string[]) => void;
  onSetShipping: (categoryId: string, shippingMethodIds: string[]) => void;
  onSetImage: (categoryId: string, imageUrl: string | null) => Promise<void> | void;
}

export const CategoriesSection = ({ categories, onAdd, onRename, onDelete, onAddSub, onDeleteSub, onReorderCats, onReorderSubs, onSetShipping, onSetImage }: CatSectionProps) => {
  const [expandedCat, setExpandedCat] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showAddSubModal, setShowAddSubModal] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newSubName, setNewSubName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [shippingDialogCat, setShippingDialogCat] = useState<{ id: string; name: string; selected: string[] } | null>(null);
  const [allShippingMethods, setAllShippingMethods] = useState<{ id: string; title: string; price: number }[]>([]);
  const [libPickerFor, setLibPickerFor] = useState<string | null>(null);
  const [uploadingCatId, setUploadingCatId] = useState<string | null>(null);
  const [actionCatId, setActionCatId] = useState<string | null>(null);
  const actionCat = categories.find((c) => c.id === actionCatId) || null;
  const [iconCatId, setIconCatId] = useState<string | null>(null);
  const iconCat = categories.find((c) => c.id === iconCatId) || null;
  const [settingsCat, setSettingsCat] = useState<
    { id: string; name: string; exclusive_cart: boolean; reseller_hidden: boolean } | null
  >(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);

  const openSettingsDialog = async (id: string, name: string) => {
    setSettingsCat({ id, name, exclusive_cart: false, reseller_hidden: false });
    setSettingsLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await shopInvoke({
        body: { action: "get_category_settings", session_token: token, id },
      });
      if (data?.success && data.settings) {
        setSettingsCat({
          id,
          name,
          exclusive_cart: !!data.settings.exclusive_cart,
          reseller_hidden: !!data.settings.reseller_hidden,
        });
      } else {
        toast.error(data?.error || "Impossible de charger les paramètres");
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  const saveSettings = async () => {
    if (!settingsCat) return;
    setSettingsSaving(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await shopInvoke({
        body: {
          action: "update_category_settings",
          session_token: token,
          id: settingsCat.id,
          exclusive_cart: settingsCat.exclusive_cart,
          reseller_hidden: settingsCat.reseller_hidden,
        },
      });
      if (data?.success) {
        toast.success("Paramètres enregistrés");
        setSettingsCat(null);
      } else {
        toast.error(data?.error || "Erreur lors de l'enregistrement");
      }
    } finally {
      setSettingsSaving(false);
    }
  };


  const uploadCategoryImage = async (categoryId: string, file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image trop lourde (max 10 Mo)");
      return;
    }
    setUploadingCatId(categoryId);
    try {
      let toUpload: File = file;
      try {
        toUpload = await compressImage(file, { maxDim: 1024, quality: 0.85 });
      } catch { /* fallback to original */ }
      const token = localStorage.getItem("plugs_market_token");
      const { data: signed, error: sErr } = await shopInvoke({
        body: { action: "create_product_image_upload_url", session_token: token, file_name: toUpload.name },
      });
      if (sErr || !signed?.success || !signed?.signedUrl) {
        toast.error(signed?.error || "Impossible de préparer l'upload");
        return;
      }
      const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
      const uploadUrl = String(signed.signedUrl).startsWith("http")
        ? signed.signedUrl
        : `${supabaseUrl}/storage/v1${signed.signedUrl}`;
      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": toUpload.type || "image/jpeg", "x-upsert": "false" },
        body: toUpload,
      });
      if (!putRes.ok) {
        toast.error("Erreur upload image");
        return;
      }
      await onSetImage(categoryId, signed.public_url as string);
    } finally {
      setUploadingCatId(null);
    }
  };

  const openShippingDialog = async (cat: { id: string; name: string; shipping_method_ids?: string[] }) => {
    setShippingDialogCat({ id: cat.id, name: cat.name, selected: [...(cat.shipping_method_ids || [])] });
    // Toujours rafraîchir : de nouveaux modes d'envoi peuvent avoir été créés entre-temps
    const { data } = await supabase
      .from("shipping_methods")
      .select("id, title, price")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    setAllShippingMethods((data as any[]) || []);
  };


  const catDrag = useDragReorder(categories, async (reordered) => {
    await onReorderCats(reordered.map((c) => c.id));
  });

  return (
    <div className="space-y-4">
              <Button
          className="w-full gap-2"
          onClick={() => { setNewName(""); setShowAddModal(true); }}
        >
          <Plus size={16} /> Ajouter un menu
        </Button>

      {/* Add Menu Modal */}
      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Nouveau menu</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nom du menu..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && newName.trim()) {
                  onAdd(newName);
                  setNewName("");
                  setShowAddModal(false);
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddModal(false)}>Annuler</Button>
            <Button
              disabled={!newName.trim()}
              onClick={() => {
                onAdd(newName);
                setNewName("");
                setShowAddModal(false);
              }}
            >
              Créer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Subcategory Modal */}
      <Dialog open={!!showAddSubModal} onOpenChange={(open) => { if (!open) setShowAddSubModal(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Nouvelle sous-catégorie</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Input
              value={newSubName}
              onChange={(e) => setNewSubName(e.target.value)}
              placeholder="Nom de la sous-catégorie..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && newSubName.trim() && showAddSubModal) {
                  onAddSub(showAddSubModal, newSubName);
                  setNewSubName("");
                  setShowAddSubModal(null);
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddSubModal(null)}>Annuler</Button>
            <Button
              disabled={!newSubName.trim()}
              onClick={() => {
                if (showAddSubModal) {
                  onAddSub(showAddSubModal, newSubName);
                  setNewSubName("");
                  setShowAddSubModal(null);
                }
              }}
            >
              Créer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="space-y-2" ref={catDrag.listRef}>
        {catDrag.orderedItems.map((cat, catIdx) => (
          <div
            key={cat.id}
            data-drag-item
            draggable={!false}
            onDragStart={() => catDrag.onDragStart(catIdx)}
            onDragOver={(e) => catDrag.onDragOver(e, catIdx)}
            onDrop={() => catDrag.onDrop(catIdx)}
            onDragEnd={catDrag.onDragEnd}
            onTouchStart={(e) => catDrag.onTouchStart(e, catIdx)}
            onTouchMove={catDrag.onTouchMove}
            onTouchEnd={catDrag.onTouchEnd}
            className={`rounded-xl bg-card card-neon-border overflow-hidden transition-all ${
              catDrag.dragIndex === catIdx ? "opacity-50 scale-95" : ""
            } ${catDrag.overIndex === catIdx && catDrag.dragIndex !== catIdx ? "ring-2 ring-primary" : ""}`}
          >
            <div className="w-full flex items-start gap-2 p-3">
              <div className="shrink-0 mt-1 cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground">
                <GripVertical size={16} />
              </div>
              {cat.image_url ? (
                <img src={cat.image_url} alt="" className="w-9 h-9 rounded-md object-cover border border-border shrink-0" />
              ) : (
                <div className="w-9 h-9 rounded-md bg-muted/40 flex items-center justify-center shrink-0">
                  <FolderTree size={16} className="text-primary" />
                </div>
              )}

              <button
                onClick={() => setExpandedCat(expandedCat === cat.id ? null : cat.id)}
                className="flex-1 min-w-0 text-left"
              >
                {editingId === cat.id ? (
                  <input
                    value={editName}
                    autoFocus
                    onChange={(e) => setEditName(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => {
                      const trimmed = editName.trim();
                      if (trimmed && trimmed !== cat.name) onRename(cat.id, trimmed);
                      setEditingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const trimmed = editName.trim();
                        if (trimmed && trimmed !== cat.name) onRename(cat.id, trimmed);
                        setEditingId(null);
                      }
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className="w-full px-2 py-1 rounded-sm bg-secondary border border-primary text-sm text-foreground focus:outline-hidden"
                  />
                ) : (
                  <>
                    <p className="font-semibold text-foreground text-sm break-words leading-snug">{cat.name}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {cat.subcategories.length} sous-catégorie{cat.subcategories.length > 1 ? "s" : ""}
                    </p>
                  </>
                )}
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  title="Actions"
                  onClick={(e) => { e.stopPropagation(); setActionCatId(cat.id); }}
                >
                  <MoreVertical size={16} />
                </Button>
                <button
                  onClick={() => setExpandedCat(expandedCat === cat.id ? null : cat.id)}
                  className="h-8 w-8 inline-flex items-center justify-center text-muted-foreground"
                  aria-label={expandedCat === cat.id ? "Réduire" : "Développer"}
                >
                  {expandedCat === cat.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              </div>
            </div>

            {expandedCat === cat.id && (
              <SubcategoriesDragList
                subcategories={cat.subcategories}
                catId={cat.id}
                onAddSub={onAddSub}
                onDeleteSub={onDeleteSub}
                onReorderSubs={onReorderSubs}
                setNewSubName={setNewSubName}
                setShowAddSubModal={setShowAddSubModal}
              />
            )}
          </div>
        ))}
      </div>

      {/* Menu Actions Dialog */}
      <Dialog open={!!actionCat} onOpenChange={(open) => { if (!open) setActionCatId(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle className="break-words text-base">{actionCat?.name}</DialogTitle>
          </DialogHeader>
          {actionCat && (
            <div className="space-y-1.5 py-1">
              <button
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-accent text-left text-sm text-foreground"
                onClick={() => { setEditingId(actionCat.id); setEditName(actionCat.name); setActionCatId(null); }}
              >
                <Edit2 size={16} className="text-primary" /> Renommer le menu
              </button>

              <button
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-accent text-left text-sm text-foreground"
                onClick={() => { setIconCatId(actionCat.id); setActionCatId(null); }}
              >
                <ImageIcon size={16} className="text-primary" /> Modifier l'icône
              </button>


              <button
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-accent text-left text-sm text-foreground"
                onClick={() => { openShippingDialog(actionCat as any); setActionCatId(null); }}
              >
                <Truck size={16} className="text-primary" /> Modes d'envoi
              </button>

              <button
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-accent text-left text-sm text-foreground"
                onClick={() => { openSettingsDialog(actionCat.id, actionCat.name); setActionCatId(null); }}
              >
                <Settings size={16} className="text-primary" /> Paramètres
              </button>



              <button
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-destructive/10 text-left text-sm text-destructive"
                onClick={() => {
                  if (confirm(`Supprimer le menu "${actionCat.name}" et ses sous-catégories ?`)) {
                    onDelete(actionCat.id);
                    setActionCatId(null);
                  }
                }}
              >
                <Trash2 size={16} /> Supprimer le menu
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Icon Dialog */}
      <Dialog open={!!iconCat} onOpenChange={(open) => { if (!open) setIconCatId(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle className="break-words text-base">Icône — {iconCat?.name}</DialogTitle>
          </DialogHeader>
          {iconCat && (
            <div className="space-y-1.5 py-1">
              <label className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-accent text-left text-sm text-foreground cursor-pointer">
                {uploadingCatId === iconCat.id ? (
                  <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                ) : (
                  <ImageIcon size={16} className="text-primary" />
                )}
                {iconCat.image_url ? "Changer l'icône (upload)" : "Ajouter une icône (upload)"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingCatId === iconCat.id}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    const id = iconCat.id;
                    if (e.target) e.target.value = "";
                    if (f) { await uploadCategoryImage(id, f); setIconCatId(null); }
                  }}
                />
              </label>

              <button
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-accent text-left text-sm text-foreground"
                onClick={() => { setLibPickerFor(iconCat.id); setIconCatId(null); }}
              >
                <FolderOpen size={16} className="text-primary" /> Choisir depuis la bibliothèque
              </button>

              {iconCat.image_url && (
                <button
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-accent text-left text-sm text-foreground"
                  onClick={() => { onSetImage(iconCat.id, null); setIconCatId(null); }}
                >
                  <X size={16} className="text-destructive" /> Retirer l'icône
                </button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>




      {/* Shipping Methods Dialog */}
      <Dialog open={!!shippingDialogCat} onOpenChange={(open) => { if (!open) setShippingDialogCat(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md sm:max-w-md max-h-[80vh] overflow-y-auto rounded-xl">
          <DialogHeader>
            <DialogTitle>Modes d'envoi — {shippingDialogCat?.name}</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-2">
            <p className="text-xs text-muted-foreground">
              Sélectionnez les modes d'envoi proposés pour les produits postaux de ce menu. Si rien n'est coché, tous les modes actifs sont proposés.
            </p>
            {allShippingMethods.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">Aucun mode d'envoi actif. Créez-en dans Shipping.</p>
            ) : (
              <div className="space-y-1.5">
                {allShippingMethods.map((sm) => {
                  const checked = shippingDialogCat?.selected.includes(sm.id) ?? false;
                  return (
                    <label key={sm.id} className="flex items-center gap-3 p-3 rounded-lg bg-secondary/50 border border-border cursor-pointer hover:border-primary transition-colors">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setShippingDialogCat((prev) => {
                            if (!prev) return prev;
                            const next = e.target.checked
                              ? [...prev.selected, sm.id]
                              : prev.selected.filter((id) => id !== sm.id);
                            return { ...prev, selected: next };
                          });
                        }}
                        className="h-4 w-4 accent-primary"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-foreground truncate">{sm.title}</div>
                        <div className="text-xs text-muted-foreground">{sm.price.toFixed(2)} €</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShippingDialogCat(null)}>Annuler</Button>
            <Button onClick={() => {
              if (shippingDialogCat) {
                onSetShipping(shippingDialogCat.id, shippingDialogCat.selected);
                setShippingDialogCat(null);
              }
            }}>Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Menu Settings Dialog */}
      <Dialog open={!!settingsCat} onOpenChange={(open) => { if (!open) setSettingsCat(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md sm:max-w-md max-h-[80vh] overflow-y-auto rounded-xl">
          <DialogHeader>
            <DialogTitle className="break-words text-base">Paramètres — {settingsCat?.name}</DialogTitle>
          </DialogHeader>
          {settingsLoading ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Chargement…</p>
          ) : settingsCat && (
            <div className="space-y-3 py-1">
              <div className="p-3 rounded-lg border border-border space-y-2">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground">Achats entre menus différents</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Si activé, les produits de ce menu ne peuvent pas être ajoutés au panier avec des produits
                      d'un autre menu.
                    </p>
                  </div>
                  <Switch
                    checked={settingsCat.exclusive_cart}
                    onCheckedChange={(v) => setSettingsCat({ ...settingsCat, exclusive_cart: v })}
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg border border-border space-y-2">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground">Achat API revendeur</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Si activé, ce menu et ses produits sont masqués du catalogue API revendeur : aucune boutique
                      revendeuse, actuelle ou future, ne peut les voir ni les commander.
                    </p>
                  </div>
                  <Switch
                    checked={settingsCat.reseller_hidden}
                    onCheckedChange={(v) => setSettingsCat({ ...settingsCat, reseller_hidden: v })}
                  />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsCat(null)} disabled={settingsSaving}>Annuler</Button>
            <Button onClick={saveSettings} disabled={settingsSaving || settingsLoading}>
              {settingsSaving ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>



      <MediaLibraryPicker
        open={libPickerFor !== null}
        onClose={() => setLibPickerFor(null)}
        accept="image"
        multiple={false}
        max={1}
        onSelect={(items: MediaLibraryItem[]) => {
          const it = items[0];
          if (it && libPickerFor) {
            onSetImage(libPickerFor, it.url);
          }
          setLibPickerFor(null);
        }}
      />
    </div>
  );
};

// --- Subcategories Drag List ---
export const SubcategoriesDragList = ({
  subcategories, catId, onDeleteSub, onReorderSubs, setNewSubName, setShowAddSubModal,
}: {
  subcategories: { id: string; name: string }[]; catId: string;
  onDeleteSub: (id: string) => void;
  onReorderSubs: (ids: string[]) => void;
  setNewSubName: (v: string) => void;
  setShowAddSubModal: (v: string | null) => void;
  onAddSub: (catId: string, name: string) => void;
}) => {
  const subDrag = useDragReorder(subcategories, async (reordered) => {
    await onReorderSubs(reordered.map((s) => s.id));
  });

  return (
    <div className="px-4 pb-4 border-t border-border pt-3 space-y-3">
              <Button size="sm" variant="outline" className="gap-1 text-xs"
          onClick={() => { setNewSubName(""); setShowAddSubModal(catId); }}>
          <Plus size={12} /> Ajouter sous-catégorie
        </Button>
      <div className="space-y-1.5" ref={subDrag.listRef}>
        {subDrag.orderedItems.map((sub, i) => (
          <div key={sub.id} data-drag-item draggable={!false}
            onDragStart={() => subDrag.onDragStart(i)}
            onDragOver={(e) => subDrag.onDragOver(e, i)}
            onDrop={() => subDrag.onDrop(i)}
            onDragEnd={subDrag.onDragEnd}
            onTouchStart={(e) => subDrag.onTouchStart(e, i)}
            onTouchMove={subDrag.onTouchMove}
            onTouchEnd={subDrag.onTouchEnd}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary border border-border text-xs font-medium text-foreground transition-all ${
              subDrag.dragIndex === i ? "opacity-50 scale-95" : ""
            } ${subDrag.overIndex === i && subDrag.dragIndex !== i ? "ring-2 ring-primary" : ""}`}
          >
            {<div className="shrink-0 cursor-grab active:cursor-grabbing touch-none text-muted-foreground"><GripVertical size={12} /></div>}
            {sub.name}
                          <button onClick={() => onDeleteSub(sub.id)} className="text-muted-foreground hover:text-destructive transition-colors ml-auto">
                <Trash2 size={10} />
              </button>
          </div>
        ))}
      </div>
    </div>
  );
};

// --- Farms Section ---
interface FarmsSectionProps {
  farms: { id: string; name: string }[];
  onAdd: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

const FarmsSection = ({ farms, onAdd, onRename, onDelete }: FarmsSectionProps) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  return (
    <div className="space-y-4">
      <Button
        className="w-full gap-2"
        onClick={() => { setNewName(""); setShowAddModal(true); }}
      >
        <Plus size={16} /> Ajouter une catégorie
      </Button>

      {/* Add Farm Modal */}
      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Nouvelle catégorie</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nom de la catégorie..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && newName.trim()) {
                  onAdd(newName);
                  setNewName("");
                  setShowAddModal(false);
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddModal(false)}>Annuler</Button>
            <Button
              disabled={!newName.trim()}
              onClick={() => {
                onAdd(newName);
                setNewName("");
                setShowAddModal(false);
              }}
            >
              Créer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="space-y-2">
        {farms.map((farm) => (
          <div key={farm.id} className="p-3 rounded-xl bg-card card-neon-border flex items-center justify-between">
            {editingId === farm.id ? (
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { onRename(farm.id, editName); setEditingId(null); }
                  if (e.key === "Escape") setEditingId(null);
                }}
                className="flex-1 px-2 py-1 rounded-sm bg-secondary border border-primary text-sm text-foreground focus:outline-hidden mr-2"
              />
            ) : (
              <span className="text-sm font-medium text-foreground">{farm.name}</span>
            )}
            <div className="flex gap-1 shrink-0">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setEditingId(farm.id); setEditName(farm.name); }}>
                <Edit2 size={14} />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => {
                if (confirm(`Supprimer "${farm.name}" ?`)) onDelete(farm.id);
              }}>
                <Trash2 size={14} />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AdminShop;
