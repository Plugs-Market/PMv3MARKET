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
import AdminPlugins from "@/components/AdminPlugins";
import AdminDatabase from "@/components/AdminDatabase";
import AdminChatManagement from "@/components/AdminChatManagement";
import AdminChangelogs from "@/components/AdminChangelogs";

const AdminPanel = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>("dashboard");

  if (user?.grade !== "Admin" && user?.grade !== "Demo Admin") {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto text-center">
        <p className="text-destructive font-semibold">Accès refusé</p>
      </div>
    );
  }

  const isReadOnly = user?.grade === "Demo Admin";

  return (
    <div className="min-h-screen bg-background pb-24">
      {activeTab === "dashboard" && <AdminDashboard onNavigate={(tab) => setActiveTab(tab as AdminTab)} />}
      {activeTab === "users" && <AdminUsersList isReadOnly={isReadOnly} onBack={() => setActiveTab("dashboard")} />}
      {activeTab === "shop" && <AdminShop onBack={() => setActiveTab("dashboard")} isReadOnly={isReadOnly} />}
      {activeTab === "telegram" && <AdminTelegram onBack={() => setActiveTab("tools")} isReadOnly={isReadOnly} />}
      {activeTab === "faq" && <AdminFAQ onBack={() => setActiveTab("dashboard")} isReadOnly={isReadOnly} />}
      {activeTab === "website" && <AdminWebsite onBack={() => setActiveTab("dashboard")} onNavigate={(tab) => setActiveTab(tab as AdminTab)} isReadOnly={isReadOnly} />}
      {activeTab === "stats" && <AdminStats onBack={() => setActiveTab("tools")} />}
      {activeTab === "tools" && <AdminTools onBack={() => setActiveTab("dashboard")} onNavigate={(tab) => setActiveTab(tab as AdminTab)} isReadOnly={isReadOnly} />}
      {activeTab === "wallet" && <AdminWallet onBack={() => setActiveTab("tools")} isReadOnly={isReadOnly} />}
      {activeTab === "plugins" && <AdminPlugins onBack={() => setActiveTab("tools")} isReadOnly={isReadOnly} />}
      {activeTab === "database" && <AdminDatabase onBack={() => setActiveTab("tools")} isReadOnly={isReadOnly} />}
      {activeTab === "chat" && <AdminChatManagement onBack={() => setActiveTab("tools")} isReadOnly={isReadOnly} />}
      {activeTab === "changelogs" && <AdminChangelogs onBack={() => setActiveTab("tools")} isReadOnly={isReadOnly} />}
      <AdminBottomNav activeTab={activeTab} onTabChange={setActiveTab} onBack={onBack} />
    </div>
  );
};

export default AdminPanel;