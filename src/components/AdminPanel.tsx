import { useState, useEffect } from "react";
import { scrollToPageTop } from "@/lib/scroll";
import { useAuth } from "@/hooks/useAuth";
import AdminBottomNav, { AdminTab } from "@/components/AdminBottomNav";
import AdminDashboard from "@/components/AdminDashboard";
import AdminUsersList from "@/components/AdminUsersList";
import AdminShop from "@/components/AdminShop";
import AdminProducts from "@/components/AdminProducts";
import AdminTelegram from "@/components/AdminTelegram";
import AdminFAQ from "@/components/AdminFAQ";
import AdminWebsite from "@/components/AdminWebsite";
import AdminStats from "@/components/AdminStats";
import AdminTools from "@/components/AdminTools";
import AdminWallet from "@/components/AdminWallet";
import AdminLtcWallet from "@/components/AdminLtcWallet";
import AdminEthWallet from "@/components/AdminEthWallet";
import AdminDatabase from "@/components/AdminDatabase";
import AdminChatManagement from "@/components/AdminChatManagement";
import AdminChangelogs from "@/components/AdminChangelogs";
import AdminStickers from "@/components/AdminStickers";
import AdminCustomerService from "@/components/AdminCustomerService";
import AdminBannedUsers from "@/components/AdminBannedUsers";
import AdminMedia from "@/components/AdminMedia";
import AdminDiscord from "@/components/AdminDiscord";
import AdminSyncTemplate from "@/components/AdminSyncTemplate";
import AdminBlog from "@/components/AdminBlog/AdminBlog";
import AdminReferrals from "@/components/AdminReferrals";
import AdminBitrefill from "@/components/AdminBitrefill";
import AdminKinguin from "@/components/AdminKinguin";
import AdminCBDEau from "@/components/AdminCBDEau";
import AdminApiCredentials from "@/components/AdminApiCredentials";
import AdminReseller from "@/components/AdminReseller";
import AdminResellerSource from "@/components/AdminResellerSource";
import AdminResellerImport from "@/components/AdminResellerImport";
import AdminMcpServer from "@/components/AdminMcpServer";


import ScrollToTopButton from "@/components/ScrollToTopButton";

import { ForceNeonTheme as ForceDefaultSkin } from "@/themes/ThemeProvider";




const AdminPanel = ({ onBack, initialTab: initialTabProp, initialTicketOrderId, initialSupportSection, initialProductsSection }: { onBack: () => void; initialTab?: AdminTab; initialTicketOrderId?: string | null; initialSupportSection?: "orders" | "tickets" | "transactions" | null; initialProductsSection?: "reviews" | null }) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTabProp || "dashboard");
  const [productFormActive, setProductFormActive] = useState(false);
  // Onglets "API" enfants de la section Produits : on conserve la sous-section "apis" uniquement pour ces allers-retours
  const API_CHILD_TABS: string[] = ["bitrefill", "kinguin", "cbdeau", "reseller_import", "products"];
  // Onglets enfants de la section Boutique (wallets, API reseller)
  const PAYMENT_CHILD_TABS: string[] = ["wallet", "ltcwallet", "ethwallet", "reseller", "shop"];
  const navigateAdmin = (tab: AdminTab) => {
    if (!API_CHILD_TABS.includes(tab)) localStorage.removeItem("admin_products_section");
    if (!PAYMENT_CHILD_TABS.includes(tab)) localStorage.removeItem("admin_shop_section");
    setActiveTab(tab);
    scrollToPageTop();
  };

  // Quitter le panel admin réinitialise les sous-sections mémorisées
  useEffect(() => () => {
    localStorage.removeItem("admin_products_section");
    localStorage.removeItem("admin_shop_section");
  }, []);

  if (user?.grade !== "Admin") {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto text-center">
        <p className="text-destructive font-semibold">Accès refusé</p>
      </div>
    );
  }

  return (
    <ForceDefaultSkin>
    <div className="min-h-screen bg-background">
      {activeTab === "dashboard" && <AdminDashboard onNavigate={(tab) => navigateAdmin(tab as AdminTab)} />}
      {activeTab === "users" && <AdminUsersList onBack={() => navigateAdmin("dashboard")} onNavigate={(tab) => navigateAdmin(tab as AdminTab)} />}
      {activeTab === "shop" && <AdminShop onBack={() => navigateAdmin("dashboard")} onNavigate={(tab) => navigateAdmin(tab as AdminTab)} />}
      {activeTab === "products" && <AdminProducts onBack={() => navigateAdmin("shop")} onNavigate={(tab) => navigateAdmin(tab as AdminTab)} onProductFormActive={setProductFormActive} initialSection={initialProductsSection} />}
      {activeTab === "support" && <AdminCustomerService onBack={() => navigateAdmin("shop")} initialTicketOrderId={initialTicketOrderId} initialSection={initialSupportSection} />}
      {activeTab === "telegram" && <AdminTelegram onBack={() => navigateAdmin("tools")} />}
      {activeTab === "discord" && <AdminDiscord onBack={() => navigateAdmin("tools")} />}
      {activeTab === "faq" && <AdminFAQ onBack={() => navigateAdmin("dashboard")} />}
      {activeTab === "website" && <AdminWebsite onBack={() => navigateAdmin("dashboard")} onNavigate={(tab) => navigateAdmin(tab as AdminTab)} onFullscreenEditor={setProductFormActive} />}
      {activeTab === "stats" && <AdminStats onBack={() => navigateAdmin("tools")} />}
      {activeTab === "tools" && <AdminTools onBack={() => navigateAdmin("dashboard")} onNavigate={(tab) => navigateAdmin(tab as AdminTab)} />}
      {activeTab === "wallet" && <AdminWallet onBack={() => navigateAdmin("shop")} />}
      {activeTab === "ltcwallet" && <AdminLtcWallet onBack={() => navigateAdmin("shop")} />}
      {activeTab === "ethwallet" && <AdminEthWallet onBack={() => navigateAdmin("shop")} />}
      {activeTab === "database" && <AdminDatabase onBack={() => navigateAdmin("tools")} />}
      {activeTab === "chat" && <AdminChatManagement onBack={() => navigateAdmin("dashboard")} />}
      {activeTab === "changelogs" && <AdminChangelogs onBack={() => navigateAdmin("tools")} />}
      {activeTab === "stickers" && <AdminStickers onBack={() => navigateAdmin("tools")} />}
      {activeTab === "banned" && <AdminBannedUsers onBack={() => navigateAdmin("users")} />}
      {activeTab === "medias" && <AdminMedia onBack={() => navigateAdmin("dashboard")} />}
      {activeTab === "sync" && <AdminSyncTemplate onBack={() => navigateAdmin("tools")} />}
      {activeTab === "blog" && <AdminBlog onBack={() => navigateAdmin("dashboard")} />}
      {activeTab === "referrals" && <AdminReferrals onBack={() => navigateAdmin("users")} />}
      {activeTab === "bitrefill" && <AdminBitrefill onBack={() => navigateAdmin("products")} />}
      {activeTab === "kinguin" && <AdminKinguin onBack={() => navigateAdmin("products")} />}
      {activeTab === "cbdeau" && <AdminCBDEau onBack={() => navigateAdmin("products")} />}
      {activeTab === "api_credentials" && <AdminApiCredentials onBack={() => navigateAdmin("tools")} />}
      {activeTab === "reseller" && <AdminReseller onBack={() => navigateAdmin("shop")} />}
      {activeTab === "reseller_source" && <AdminResellerSource onBack={() => navigateAdmin("tools")} />}
      {activeTab === "reseller_import" && <AdminResellerImport onBack={() => navigateAdmin("products")} />}
      {activeTab === "mcp" && <AdminMcpServer onBack={() => navigateAdmin("tools")} />}



      {!productFormActive && (
        <AdminBottomNav activeTab={activeTab} onTabChange={navigateAdmin} onBack={onBack} />
      )}
      <ScrollToTopButton />
    </div>
    </ForceDefaultSkin>
  );
};

export default AdminPanel;