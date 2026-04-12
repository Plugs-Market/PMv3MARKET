import { LayoutDashboard, Users, ArrowLeft, Store, Bot, HelpCircle, Globe, MessageCircle, BarChart3, Wrench, Wallet, Puzzle, Database, LucideIcon } from "lucide-react";

export type AdminTab = "dashboard" | "users" | "shop" | "telegram" | "faq" | "website" | "tickets" | "stats" | "tools" | "wallet" | "plugins" | "database";

interface AdminBottomNavProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onBack: () => void;
}

const TAB_META: Record<AdminTab, { label: string; icon: LucideIcon }> = {
  dashboard: { label: "Dashboard", icon: LayoutDashboard },
  users: { label: "Users", icon: Users },
  shop: { label: "Boutique", icon: Store },
  telegram: { label: "Telegram", icon: Bot },
  faq: { label: "FAQ", icon: HelpCircle },
  website: { label: "Website", icon: Globe },
  tickets: { label: "Tickets", icon: MessageCircle },
  stats: { label: "Stats", icon: BarChart3 },
  tools: { label: "Outils", icon: Wrench },
  wallet: { label: "Wallet", icon: Wallet },
  plugins: { label: "Plugins", icon: Puzzle },
  database: { label: "Database", icon: Database },
};

const AdminBottomNav = ({ activeTab, onTabChange, onBack }: AdminBottomNavProps) => {
  const rightTab = activeTab !== "dashboard" ? activeTab : null;

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-[1200] pb-3 pt-4 px-4 pointer-events-none">
      <div className="pointer-events-auto">
      <div className="max-w-xs mx-auto rounded-full bg-card/85 backdrop-blur-xl card-neon-border neon-glow">
        <div className="flex justify-around items-center h-12">
          <button
            onClick={onBack}
            className="p-2.5 rounded-full transition-all duration-300 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={20} />
          </button>

          <button
            onClick={() => onTabChange("dashboard")}
            className={`p-2.5 rounded-full transition-all duration-300 ${
              activeTab === "dashboard"
                ? "text-primary neon-shadow bg-primary/10"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutDashboard size={20} />
          </button>

          {rightTab && (() => {
            const { icon: Icon } = TAB_META[rightTab];
            return (
              <button
                onClick={() => onTabChange(rightTab)}
                className="p-2.5 rounded-full transition-all duration-300 text-primary neon-shadow bg-primary/10"
              >
                <Icon size={20} />
              </button>
            );
          })()}
        </div>
      </div>
      </div>
    </nav>
  );
};

export default AdminBottomNav;
