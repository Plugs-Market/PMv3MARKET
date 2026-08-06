import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ClipboardList, TicketCheck, Headset, ListOrdered, Store, Send } from "lucide-react";
import AdminOrders from "@/components/AdminOrders";
import AdminTickets from "@/components/AdminTickets";
import { RechargeTransactionsPage } from "@/components/AdminPaymentMethods";
import AdminResellerActivity from "@/components/AdminResellerActivity";
import AdminTelegramSupportChats from "@/components/AdminTelegramSupportChats";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import { scrollToPageTop } from "@/lib/scroll";

type Section = "home" | "orders" | "tickets" | "transactions" | "reseller" | "telegram";


const AdminCustomerService = ({ onBack, initialTicketOrderId, initialSection }: { onBack: () => void; initialTicketOrderId?: string | null; initialSection?: Section | null }) => {
  const { user } = useAuth();
  const [activeSection, setActiveSection] = useState<Section>(initialTicketOrderId ? "tickets" : (initialSection ?? "home"));
  const [isChildFullScreen, setIsChildFullScreen] = useState(false);

  if (user?.grade !== "Admin") return null;

  const goToSection = (section: Section) => {
    setActiveSection(section);
    scrollToPageTop();
  };
  const goBackToHome = () => goToSection("home");

  const widgets: WidgetItem[] = [
    { id: "orders", label: "Commandes", description: "Voir et gérer les commandes", icon: ClipboardList, onClick: () => goToSection("orders") },
    { id: "tickets", label: "Tickets", description: "Support et tickets clients", icon: TicketCheck, onClick: () => goToSection("tickets") },
    { id: "transactions", label: "Transactions", description: "Historique des transactions de rechargement", icon: ListOrdered, onClick: () => goToSection("transactions") },
    { id: "reseller", label: "Reseller", description: "Ventes, achats et transactions revendeurs", icon: Store, onClick: () => goToSection("reseller") },
    { id: "telegram", label: "Telegram", description: "Conversations du bot support (mode secrétariat)", icon: Send, onClick: () => goToSection("telegram") },
  ];


  if (activeSection === "home") {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Headset className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Service Client</h2>
        </div>
        <DraggableWidgetGrid items={widgets} storageKey="admin_customer_service_order" />
      </div>
    );
  }

  if (activeSection === "transactions") {
    return <RechargeTransactionsPage onBack={goBackToHome} />;
  }

  if (activeSection === "telegram") {
    return <AdminTelegramSupportChats onBack={goBackToHome} />;
  }

  if (activeSection === "reseller") {
    return <AdminResellerActivity onBack={goBackToHome} />;
  }


  const titles: Record<"orders" | "tickets", string> = {
    orders: "Commandes",
    tickets: "Tickets",
  };

  return (
    <div
      className={`${isChildFullScreen ? '' : 'px-4 py-6'} pb-12 max-w-2xl mx-auto`}
      style={!isChildFullScreen ? ({ ["--admin-sticky-top" as any]: "62px" }) : undefined}
    >
      {!isChildFullScreen && (
        <div
          className="admin-sticky-head flex items-center gap-3 mb-3"
          style={{ ["--admin-sticky-top" as any]: "0px", ["--admin-head-pull" as any]: "1.5rem", zIndex: 40 }}
        >
          <Button variant="ghost" size="icon" onClick={goBackToHome} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Headset className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">{titles[activeSection as "orders" | "tickets"]}</h2>
        </div>
      )}

      {activeSection === "tickets" ? (
        <AdminTickets initialOrderId={initialTicketOrderId ?? undefined} onBack={initialTicketOrderId ? goBackToHome : undefined} onFullScreenChange={setIsChildFullScreen} />
      ) : activeSection === "orders" ? (
        <AdminOrders onFullScreenChange={setIsChildFullScreen} />
      ) : null}
    </div>
  );
};

export default AdminCustomerService;
