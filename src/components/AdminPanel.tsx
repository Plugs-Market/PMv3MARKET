import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import AdminBottomNav, { AdminTab } from "@/components/AdminBottomNav";
import AdminDashboard from "@/components/AdminDashboard";
import AdminUsersList from "@/components/AdminUsersList";
import AdminShop from "@/components/AdminShop";
import AdminTelegram from "@/components/AdminTelegram";
import AdminFAQ from "@/components/AdminFAQ";
import AdminWebsite from "@/components/AdminWebsite";
import AdminStats from "@/components/AdminStats";
import AdminTools from "@/components/AdminTools";
import AdminWallet from "@/components/AdminWallet";
import AdminLtcWallet from "@/components/AdminLtcWallet";
import AdminEthWallet from "@/components/AdminEthWallet";
import AdminPlugins from "@/components/AdminPlugins";
import AdminDatabase from "@/components/AdminDatabase";
import AdminChatManagement from "@/components/AdminChatManagement";
import AdminChangelogs from "@/components/AdminChangelogs";
import AdminCasino from "@/components/AdminCasino";

const AdminPanel = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>("dashboard");

  if (user?.grade !== "Admin") {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto text-center">
        <p className="text-destructive font-semibold">Accès refusé</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      {activeTab === "dashboard" && <AdminDashboard onNavigate={(tab) => setActiveTab(tab as AdminTab)} />}
      {activeTab === "users" && <AdminUsersList onBack={() => setActiveTab("dashboard")} />}
      {activeTab === "shop" && <AdminShop onBack={() => setActiveTab("dashboard")} />}
      {activeTab === "telegram" && <AdminTelegram onBack={() => setActiveTab("tools")} />}
      {activeTab === "faq" && <AdminFAQ onBack={() => setActiveTab("dashboard")} />}
      {activeTab === "website" && <AdminWebsite onBack={() => setActiveTab("dashboard")} onNavigate={(tab) => setActiveTab(tab as AdminTab)} />}
      {activeTab === "stats" && <AdminStats onBack={() => setActiveTab("tools")} />}
      {activeTab === "tools" && <AdminTools onBack={() => setActiveTab("dashboard")} onNavigate={(tab) => setActiveTab(tab as AdminTab)} />}
      {activeTab === "wallet" && <AdminWallet onBack={() => setActiveTab("tools")} />}
      {activeTab === "ltcwallet" && <AdminLtcWallet onBack={() => setActiveTab("tools")} />}
      {activeTab === "ethwallet" && <AdminEthWallet onBack={() => setActiveTab("tools")} />}
      {activeTab === "plugins" && <AdminPlugins onBack={() => setActiveTab("tools")} />}
      {activeTab === "database" && <AdminDatabase onBack={() => setActiveTab("tools")} />}
      {activeTab === "chat" && <AdminChatManagement onBack={() => setActiveTab("tools")} />}
      {activeTab === "changelogs" && <AdminChangelogs onBack={() => setActiveTab("tools")} />}
      {activeTab === "casino" && <AdminCasino onBack={() => setActiveTab("dashboard")} />}
      <AdminBottomNav activeTab={activeTab} onTabChange={setActiveTab} onBack={onBack} />
    </div>
  );
};

export default AdminPanel;