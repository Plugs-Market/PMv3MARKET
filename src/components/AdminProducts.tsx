import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { updateShopDataCache, useShopData } from "@/hooks/useShopData";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Store, ArrowLeft, Package, FolderTree, Boxes, Star, Send, Loader2, RefreshCw, Ticket, Gamepad2, Leaf, Plug, Gift, PackagePlus, KeyRound } from "lucide-react";
import { toast } from "sonner";
import AdminProductsSection from "@/components/AdminProductsSection";
import AdminFixedPage from "@/components/AdminFixedPage";
import AdminStocks from "@/components/AdminStocks";
import AdminReviews from "@/components/AdminReviews";
import AdminGifts from "@/components/AdminGifts";
import AdminLottery from "@/components/AdminLottery";
import AdminKeysStorage from "@/components/AdminKeysStorage";

import { CategoriesSection } from "@/components/AdminShop";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import { scrollToPageTop } from "@/lib/scroll";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { discordInvoke } from "@/lib/discord/discord-admin-client";
import { shopInvoke } from "@/lib/shop/shop-admin-client";
import { discordProductAutopostVerifyInvoke } from "@/lib/discord/discord-admin-client";

type Guild = { id: string; name: string };
type Channel = { id: string; name: string; type: number; parent_id?: string | null; category_name?: string | null };
type TicketButton = { id: string; label: string; panel_name: string };

const AdminProducts = ({ onBack, onNavigate, onProductFormActive, initialSection }: { onBack: () => void; onNavigate?: (tab: string) => void; onProductFormActive?: (active: boolean) => void; initialSection?: "reviews" | null }) => {
  const { user } = useAuth();
  const { categories, products, loading, fresh, refetch } = useShopData();
  const [activeSection, setActiveSection] = useState<"home" | "products" | "categories" | "stocks" | "reviews" | "apis" | "gifts" | "keys" | "lottery">(
    () => initialSection ?? (localStorage.getItem("admin_products_section") === "apis" ? "apis" : "home"),
  );
  const [productFormActive, setProductFormActive] = useState<null | { mode: "add" | "edit"; productName?: string }>(null);

  const updateFormActive = (state: null | { mode: "add" | "edit"; productName?: string }) => {
    setProductFormActive(state);
    onProductFormActive?.(state !== null);
  };


  // ---- Discord auto-post ----
  const [botConnected, setBotConnected] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [cfgLoading, setCfgLoading] = useState(false);
  const [cfgSaving, setCfgSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [guildId, setGuildId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [channelType, setChannelType] = useState<number | null>(null);
  const [supportButtonId, setSupportButtonId] = useState<string>("");
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [ticketButtons, setTicketButtons] = useState<TicketButton[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(false);
  const [firstActivation, setFirstActivation] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const handleVerifyPosts = async () => {
    setVerifying(true);
    const t = toast.loading("Vérification des posts Discord…");
    try {
      const sessionToken = localStorage.getItem("plugs_market_token");
      let offset = 0;
      const limit = 10;
      let totalReposted = 0, totalUpdated = 0, totalDeleted = 0, totalFailed = 0;
      let totalTasks = 0;
      let safety = 200; // garde-fou

      while (safety-- > 0) {
        const { data, error } = await discordProductAutopostVerifyInvoke({
          body: { session_token: sessionToken, offset, limit },
        });
        if (error) throw new Error(error.message);
        const d = data as any;
        if (!d?.ok && !d?.success) throw new Error(d?.error || "Erreur");

        totalReposted += d.reposted || 0;
        totalUpdated += d.updated || 0;
        totalDeleted += d.deleted || 0;
        totalFailed += d.failed || 0;
        totalTasks = d.total_tasks ?? totalTasks;

        const next = d.next_offset ?? (offset + (d.processed || 0));
        const done = d.done ?? (next >= totalTasks);

        toast.loading(
          `Vérification… ${Math.min(next, totalTasks)}/${totalTasks}`,
          { id: t },
        );

        if (done || next <= offset) break;
        offset = next;
      }

      toast.success(
        `Vérification terminée — ${totalReposted} reposté(s), ${totalUpdated} mis à jour, ${totalDeleted} supprimé(s)${totalFailed ? `, ${totalFailed} échec(s)` : ""}`,
        { id: t },
      );
    } catch (e: any) {
      toast.error(e.message || "Erreur lors de la vérification", { id: t });
    } finally {
      setVerifying(false);
    }
  };

  const invokeDiscord = async (action: string, payload: any = {}) => {
    const sessionToken = localStorage.getItem("plugs_market_token");
    const { data, error } = await discordInvoke({
      body: { action, session_token: sessionToken, ...payload },
    });
    if (error) throw new Error(error.message || "Erreur");
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  };

  useEffect(() => {
    if (user?.grade !== "Admin") return;
    (async () => {
      try {
        const d = await invokeDiscord("get_config");
        setBotConnected(!!d?.config?.is_connected);
      } catch { /* hide */ }
    })();
  }, [user?.grade]);

  const loadChannels = async (gid: string) => {
    setChannels([]);
    if (!gid) return;
    setChannelsLoading(true);
    try {
      const d = await invokeDiscord("announcement_list_channels", { guild_id: gid });
      setChannels(d.channels || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setChannelsLoading(false);
    }
  };

  const loadTicketButtons = async (gid: string) => {
    setTicketButtons([]);
    if (!gid) return;
    try {
      const d = await invokeDiscord("list_ticket_buttons", { guild_id: gid });
      setTicketButtons(d.buttons || []);
    } catch { /* silent */ }
  };

  const openConfigDialog = async () => {
    setShowConfig(true);
    setCfgLoading(true);
    try {
      // Charger les guilds en premier (indépendant des tables auto-post)
      // pour ne jamais cacher la combolist serveur même si la config est absente.
      const [cRes, gRes] = await Promise.allSettled([
        invokeDiscord("product_autopost_config_get"),
        invokeDiscord("list_guilds"),
      ]);

      const c = cRes.status === "fulfilled" ? cRes.value : null;
      const g = gRes.status === "fulfilled" ? gRes.value : null;

      if (cRes.status === "rejected") {
        console.warn("[autopost] config_get failed:", (cRes.reason as any)?.message);
      }
      if (gRes.status === "rejected") {
        toast.error((gRes.reason as any)?.message || "Impossible de charger les serveurs Discord");
      }

      const cfg = c?.config || {};
      setEnabled(!!cfg.enabled);
      setGuildId(cfg.guild_id || "");
      setChannelId(cfg.channel_id || "");
      setChannelType(typeof cfg.channel_type === "number" ? cfg.channel_type : null);
      setSupportButtonId(cfg.support_button_id || "");
      setGuilds(g?.guilds || []);
      setFirstActivation((c?.posted_count || 0) === 0);
      if (cfg.guild_id) {
        await Promise.allSettled([loadChannels(cfg.guild_id), loadTicketButtons(cfg.guild_id)]);
      }
    } catch (e: any) {
      toast.error(e.message || "Erreur de chargement");
    } finally {
      setCfgLoading(false);
    }

  };

  const handleSaveConfig = async () => {
    if (enabled && (!guildId || !channelId)) {
      toast.error("Sélectionne un serveur et un salon");
      return;
    }
    setCfgSaving(true);
    try {
      await invokeDiscord("product_autopost_config_save", {
        enabled,
        guild_id: guildId || null,
        channel_id: channelId || null,
        channel_type: channelType,
        support_button_id: supportButtonId || null,
        seed_existing: enabled && firstActivation,
      });
      toast.success(enabled ? "Auto-post produits activé" : "Auto-post produits désactivé");
      setShowConfig(false);
    } catch (e: any) {
      toast.error(e.message || "Erreur de sauvegarde");
    } finally {
      setCfgSaving(false);
    }
  };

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
    if (section === "apis") localStorage.setItem("admin_products_section", "apis");
    else localStorage.removeItem("admin_products_section");
    scrollToPageTop();
  };

  const goBackToHome = () => goToSection("home");

  const productWidgets: WidgetItem[] = [
    { id: "products", label: "Produits", description: "Gérer les produits du catalogue", icon: Package, onClick: () => goToSection("products") },
    { id: "categories", label: "Menus", description: "Gérer les menus & sous-catégories", icon: FolderTree, onClick: () => goToSection("categories") },
    { id: "stocks", label: "Stocks", description: "Gérer les stocks des produits", icon: Boxes, onClick: () => goToSection("stocks") },
    { id: "keys", label: "Keys Storage", description: "Stocker & livrer des clés de licence chiffrées", icon: KeyRound, onClick: () => goToSection("keys") },

    { id: "reviews", label: "Avis", description: "Modérer les avis clients", icon: Star, onClick: () => goToSection("reviews") },
    { id: "gifts", label: "Gifts", description: "Cadeaux à échanger contre des points", icon: Gift, onClick: () => goToSection("gifts") },
    { id: "lottery", label: "Loteries", description: "Concours à tickets payés en points", icon: Ticket, onClick: () => goToSection("lottery") },
    { id: "apis", label: "API", description: "Importer depuis Bitrefill, Kinguin, CBD'EAU…", icon: Plug, onClick: () => goToSection("apis") },
  ];

  const apiWidgets: WidgetItem[] = [
    { id: "bitrefill", label: "Bitrefill API", description: "Importer des gift cards & top-ups", icon: Ticket, onClick: () => onNavigate?.("bitrefill") },
    { id: "kinguin", label: "Kinguin API", description: "Importer des clés de jeux (Steam, Xbox…)", icon: Gamepad2, onClick: () => onNavigate?.("kinguin") },
    { id: "cbdeau", label: "CBD'EAU API", description: "Importer le catalogue CBD français", icon: Leaf, onClick: () => onNavigate?.("cbdeau") },
    { id: "reseller_import", label: "Import Reseller", description: "Importer les produits d'une boutique fournisseur", icon: PackagePlus, onClick: () => onNavigate?.("reseller_import") },

  ];

  const renderAutopostButton = () => {
    if (activeSection !== "products" || productFormActive) return null;
    if (user?.grade !== "Admin") return null;
    return (
      <Button
        variant="outline"
        size="icon"
        onClick={openConfigDialog}
        title="Auto-post Discord produits"
        className="shrink-0 border-primary/40 hover:border-primary/70 hover:bg-primary/10"
      >
        <Send size={16} className="text-primary" />
      </Button>
    );
  };

  const renderConfigDialog = () => (
    <Dialog open={showConfig} onOpenChange={setShowConfig}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Send size={18} className="text-primary" />
            Auto-post Discord — Produits
          </DialogTitle>
          <DialogDescription>
            Publie automatiquement chaque nouveau produit dans un salon ou forum Discord (embed + boutons). Aucun doublon.
          </DialogDescription>
        </DialogHeader>

        {cfgLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="animate-spin text-primary" size={24} />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 rounded-lg border border-border/40 bg-card/40">
              <div>
                <Label className="text-sm font-semibold">Activer</Label>
                <p className="text-xs text-muted-foreground">Publier les nouveaux produits.</p>
              </div>
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Serveur Discord</Label>
              <Select
                value={guildId}
                onValueChange={(v) => {
                  setGuildId(v);
                  setChannelId(""); setChannelType(null); setSupportButtonId("");
                  loadChannels(v); loadTicketButtons(v);
                }}
                disabled={!enabled}
              >
                <SelectTrigger><SelectValue placeholder="Choisir un serveur" /></SelectTrigger>
                <SelectContent>
                  {guilds.map((g) => (
                    <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Salon ou Forum</Label>
              <Select
                value={channelId}
                onValueChange={(v) => {
                  setChannelId(v);
                  const c = channels.find((ch) => ch.id === v);
                  setChannelType(c?.type ?? null);
                }}
                disabled={!enabled || !guildId || channelsLoading}
              >
                <SelectTrigger>
                  <SelectValue placeholder={channelsLoading ? "Chargement..." : "Choisir un salon"} />
                </SelectTrigger>
                <SelectContent>
                  {(() => {
                    const nodes: ReactElement[] = [];
                    let lastCat: string | null | undefined = undefined;
                    channels.forEach((c) => {
                      const cat = c.category_name ?? null;
                      if (cat !== lastCat) {
                        nodes.push(
                          <div
                            key={`cat-${c.parent_id ?? "none"}-${nodes.length}`}
                            className="px-2 pt-2 pb-1 text-[10px] uppercase tracking-wider text-muted-foreground/70 font-semibold"
                          >
                            {cat ?? "Sans catégorie"}
                          </div>
                        );
                        lastCat = cat;
                      }
                      nodes.push(
                        <SelectItem key={c.id} value={c.id}>
                          {c.type === 15 ? "🗂 " : c.type === 5 ? "📣 " : "# "}{c.name}
                          {c.type === 15 ? " (forum)" : ""}
                        </SelectItem>
                      );
                    });
                    return nodes;
                  })()}
                </SelectContent>
              </Select>
              {channelType === 15 && (
                <p className="text-[10px] text-muted-foreground">
                  Forum détecté : chaque produit créera un nouveau post (titre + embed + boutons).
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Bouton « Support » (optionnel)</Label>
              <Select
                value={supportButtonId || "__none__"}
                onValueChange={(v) => setSupportButtonId(v === "__none__" ? "" : v)}
                disabled={!enabled || !guildId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Aucun" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Aucun (pas de bouton support)</SelectItem>
                  {ticketButtons.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      🎫 {b.label} — {b.panel_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground">
                Bouton ticket lié à un panneau existant. Ajoute un bouton « Support » à chaque post produit.
              </p>
            </div>

            {firstActivation && enabled && (
              <p className="text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
                Première activation : seuls les <strong>nouveaux</strong> produits créés ensuite seront publiés. L'historique ne sera pas re-posté.
              </p>
            )}

            {enabled && guildId && channelId && (
              <Button
                variant="outline"
                className="w-full border-primary/40 hover:border-primary/70 hover:bg-primary/10"
                onClick={handleVerifyPosts}
                disabled={verifying || cfgSaving}
              >
                {verifying ? <Loader2 className="animate-spin mr-2" size={16} /> : <RefreshCw size={16} className="mr-2 text-primary" />}
                Vérifier les posts
              </Button>
            )}

            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setShowConfig(false)} disabled={cfgSaving || verifying}>
                Annuler
              </Button>
              <Button className="flex-1" onClick={handleSaveConfig} disabled={cfgSaving || verifying}>
                {cfgSaving ? <Loader2 className="animate-spin" size={16} /> : "Enregistrer"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );

  if (activeSection === "home") {
    return (
      <AdminFixedPage
        header={
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Store className="text-primary" size={24} />
            <h2 className="font-display text-xl font-bold neon-text">Gestion Produits</h2>
          </div>
        }
      >
        <DraggableWidgetGrid items={productWidgets} storageKey="admin_products_order" />
      </AdminFixedPage>
    );
  }

  if (activeSection === "apis") {
    return (
      <AdminFixedPage
        header={
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={goBackToHome} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Plug className="text-primary" size={24} />
            <h2 className="font-display text-xl font-bold neon-text">API</h2>
          </div>
        }
      >
        <DraggableWidgetGrid items={apiWidgets} storageKey="admin_products_apis_order" />
      </AdminFixedPage>
    );
  }

  if (activeSection === "stocks") {
    return <AdminStocks onBack={goBackToHome} />;
  }

  if (activeSection === "gifts") {
    return <AdminGifts onBack={goBackToHome} />;
  }

  if (activeSection === "lottery") {
    return <AdminLottery onBack={goBackToHome} />;
  }

  if (activeSection === "keys") {
    return <AdminKeysStorage onBack={goBackToHome} />;
  }



  const hideHeader = activeSection === "products" && productFormActive !== null;
  const waitFreshCategories = activeSection === "categories" && !fresh;

  return (
    <AdminFixedPage
      disabled={hideHeader}
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={goBackToHome} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Store className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text flex-1">
            {activeSection === "products" && "Produits"}
            {activeSection === "categories" && "Menus"}
            {activeSection === "reviews" && "Avis"}
          </h2>
          {renderAutopostButton()}
        </div>
      }
    >

      {renderConfigDialog()}

      {loading || waitFreshCategories ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : activeSection === "products" ? (
        <AdminProductsSection products={products} categories={categories} onRefetch={refetch} onFormStateChange={updateFormActive} />
      ) : activeSection === "categories" ? (
        <CategoriesSection
          categories={categories}
          onAdd={async (name) => { if (await callAdmin("add_category", { name })) { toast.success("Menu ajouté"); refetch(); } }}
          onRename={async (id, name) => { if (await callAdmin("rename_category", { id, name })) { toast.success("Menu renommé"); refetch(); } }}
          onDelete={async (id) => { if (await callAdmin("delete_category", { id })) { toast.success("Menu supprimé"); refetch(); } }}
          onAddSub={async (category_id, name) => { if (await callAdmin("add_subcategory", { category_id, name })) { toast.success("Sous-catégorie ajoutée"); refetch(); } }}
          onDeleteSub={async (id) => { if (await callAdmin("delete_subcategory", { id })) { toast.success("Sous-catégorie supprimée"); refetch(); } }}
          onReorderCats={async (ids) => {
            if (await callAdmin("reorder_categories", { category_ids: ids })) {
              updateShopDataCache((current) => ({
                ...current,
                categories: current.categories.map((category) => {
                  const order = ids.indexOf(category.id);
                  return order === -1 ? category : { ...category, sort_order: order };
                }),
              }));
              toast.success("Ordre mis à jour");
              refetch();
            } else {
              throw new Error("reorder failed");
            }
          }}
          onReorderSubs={async (ids) => {
            if (await callAdmin("reorder_subcategories", { subcategory_ids: ids })) {
              updateShopDataCache((current) => ({
                ...current,
                categories: current.categories.map((category) => ({
                  ...category,
                  subcategories: category.subcategories.map((subcategory) => {
                    const order = ids.indexOf(subcategory.id);
                    return order === -1 ? subcategory : { ...subcategory, sort_order: order };
                  }),
                })),
              }));
              toast.success("Ordre mis à jour");
              refetch();
            } else {
              throw new Error("reorder failed");
            }
          }}
          onSetShipping={async (category_id, shipping_method_ids) => { if (await callAdmin("set_category_shipping", { category_id, shipping_method_ids })) { toast.success("Modes d'envoi mis à jour"); refetch(); } }}
          onSetImage={async (id, image_url) => { if (await callAdmin("update_category", { id, image_url })) { toast.success(image_url ? "Image mise à jour" : "Image retirée"); refetch(); } }}
        />
      ) : activeSection === "reviews" ? (
        <AdminReviews />
      ) : null}
    </AdminFixedPage>
  );
};

export default AdminProducts;
