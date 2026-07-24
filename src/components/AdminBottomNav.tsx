import { LayoutDashboard, Users, ArrowLeft, Store, Bot, HelpCircle, Globe, MessageCircle, BarChart3, Wrench, Wallet, Database, ScrollText, Sticker, Package, Headset, LucideIcon, Ban, FolderOpen, MessageSquare, RefreshCw, Newspaper, Gift, Ticket, Gamepad2, Leaf, KeyRound } from "lucide-react";

export type AdminTab = "dashboard" | "users" | "shop" | "products" | "support" | "telegram" | "discord" | "faq" | "website" | "tickets" | "stats" | "tools" | "wallet" | "ltcwallet" | "ethwallet" | "database" | "chat" | "changelogs" | "stickers" | "banned" | "medias" | "sync" | "blog" | "referrals" | "bitrefill" | "kinguin" | "cbdeau" | "api_credentials";



interface AdminBottomNavProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onBack: () => void;
}

const TAB_META: Record<AdminTab, { label: string; icon: LucideIcon }> = {
  dashboard: { label: "Dashboard", icon: LayoutDashboard },
  users: { label: "Users", icon: Users },
  shop: { label: "Boutique", icon: Store },
  products: { label: "Produits", icon: Package },
  support: { label: "Service Client", icon: Headset },
  telegram: { label: "Telegram", icon: Bot },
  discord: { label: "Discord", icon: MessageSquare },
  faq: { label: "FAQ", icon: HelpCircle },
  website: { label: "Website", icon: Globe },
  tickets: { label: "Tickets", icon: MessageCircle },
  stats: { label: "Stats", icon: BarChart3 },
  tools: { label: "Outils", icon: Wrench },
  wallet: { label: "Wallet BTC", icon: Wallet },
  ltcwallet: { label: "Wallet LTC", icon: Wallet },
  ethwallet: { label: "Wallet ETH", icon: Wallet },
  database: { label: "Database", icon: Database },
  chat: { label: "Tchat", icon: MessageCircle },
  changelogs: { label: "Changelogs", icon: ScrollText },
  stickers: { label: "Stickers", icon: Sticker },
  banned: { label: "Bannis", icon: Ban },
  medias: { label: "Médias", icon: FolderOpen },
  sync: { label: "Sync", icon: RefreshCw },
  blog: { label: "Blog", icon: Newspaper },
  referrals: { label: "Parrainages", icon: Gift },
  bitrefill: { label: "Bitrefill", icon: Ticket },
  kinguin: { label: "Kinguin", icon: Gamepad2 },
  cbdeau: { label: "CBD'EAU", icon: Leaf },
  api_credentials: { label: "Clés API", icon: KeyRound },
  
};

const AdminBottomNav = ({ activeTab, onTabChange, onBack }: AdminBottomNavProps) => {
  const rightTab = activeTab !== "dashboard" ? activeTab : null;
  const totalTabs = rightTab ? 3 : 2;

  const radiusFor = (index: number) => {
    if (index === 0) return "rounded-l-full";
    if (index === totalTabs - 1) return "rounded-r-full";
    return "rounded-none";
  };

  const renderBtn = (
    index: number,
    onClick: () => void,
    Icon: LucideIcon,
    isActive: boolean
  ) => (
    <button
      key={index}
      onClick={onClick}
      className={`relative flex-1 flex items-center justify-center ${radiusFor(index)} transition-all duration-300 active:scale-95 ${
        isActive
          ? "text-primary bg-primary/10 shadow-[inset_0_0_16px_rgba(0,0,0,0.25)] ring-1 ring-inset ring-primary/30"
          : "text-muted-foreground hover:text-foreground hover:bg-gradient-to-t hover:from-muted/80 hover:to-transparent"
      }`}
    >
      <Icon size={20} />
    </button>
  );

  return (
    <nav className="fixed bottom-6 left-4 right-4 z-50">
      <div className="max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow p-0.5">
        <div className="flex items-stretch h-11 overflow-hidden rounded-full">
          {renderBtn(0, onBack, ArrowLeft, false)}
          <div className="w-px self-stretch bg-border/60" />
          {renderBtn(
            1,
            () => onTabChange("dashboard"),
            LayoutDashboard,
            activeTab === "dashboard"
          )}
          {rightTab && <div className="w-px self-stretch bg-border/60" />}
          {rightTab && (() => {
            const { icon: Icon } = TAB_META[rightTab];
            return renderBtn(2, () => onTabChange(rightTab), Icon, true);
          })()}
        </div>
      </div>
    </nav>
  );
};

export default AdminBottomNav;
