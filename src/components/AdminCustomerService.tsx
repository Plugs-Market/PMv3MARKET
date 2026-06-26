import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ClipboardList, TicketCheck, Headset } from "lucide-react";
import AdminOrders from "@/components/AdminOrders";
import AdminTickets from "@/components/AdminTickets";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import { scrollToPageTop } from "@/lib/scroll";

type Section = "home" | "orders" | "tickets";

const AdminCustomerService = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const [activeSection, setActiveSection] = useState<Section>("home");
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

  const titles: Record<Exclude<Section, "home">, string> = {
    orders: "Commandes",
    tickets: "Tickets",
  };

  return (
    <div className={`${isChildFullScreen ? '' : 'px-4 py-6'} pb-12 max-w-2xl mx-auto`}>
      {!isChildFullScreen && (
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={goBackToHome} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Headset className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">{titles[activeSection]}</h2>
        </div>
      )}

      {activeSection === "tickets" ? (
        <AdminTickets onFullScreenChange={setIsChildFullScreen} />
      ) : activeSection === "orders" ? (
        <AdminOrders onFullScreenChange={setIsChildFullScreen} />
      ) : null}
    </div>
  );
};

export default AdminCustomerService;
