import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import AdminBottomNav, { AdminTab } from "@/components/AdminBottomNav";
import AdminDashboard from "@/components/AdminDashboard";
import AdminUsersList from "@/components/AdminUsersList";
import AdminShop from "@/components/AdminShop";
import AdminTelegram from "@/components/AdminTelegram";
import AdminFAQ from "@/components/AdminFAQ";
import AdminWebsite from "@/components/AdminWebsite";
import AdminBTCPay from "@/components/AdminBTCPay";
import AdminTickets from "@/components/AdminTickets";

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
      {activeTab === "users" && <AdminUsersList isReadOnly={isReadOnly} />}
      {activeTab === "shop" && <AdminShop onBack={() => setActiveTab("dashboard")} isReadOnly={isReadOnly} />}
      {activeTab === "telegram" && <AdminTelegram onBack={() => setActiveTab("dashboard")} isReadOnly={isReadOnly} />}
      {activeTab === "faq" && <AdminFAQ onBack={() => setActiveTab("dashboard")} isReadOnly={isReadOnly} />}
      {activeTab === "website" && <AdminWebsite onBack={() => setActiveTab("dashboard")} isReadOnly={isReadOnly} />}
      {activeTab === "btcpay" && <AdminBTCPay onBack={() => setActiveTab("dashboard")} isReadOnly={isReadOnly} />}
      {activeTab === "tickets" && (
        <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
          <h2 className="font-display text-xl font-bold neon-text mb-4">Tickets Support</h2>
          <AdminTickets isReadOnly={isReadOnly} />
        </div>
      )}
      <AdminBottomNav activeTab={activeTab} onTabChange={setActiveTab} onBack={onBack} />
    </div>
  );
};

export default AdminPanel;
