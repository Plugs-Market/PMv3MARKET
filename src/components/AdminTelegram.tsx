import { useState } from "react";
import { ArrowLeft, Bot, Settings, MessageSquare, Users, Megaphone, Users2, Bell, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import AdminTelegramConfig from "@/components/AdminTelegramConfig";
import AdminTelegramWelcome from "@/components/AdminTelegramWelcome";
import AdminTelegramUsers from "@/components/AdminTelegramUsers";
import AdminTelegramAnnounce from "@/components/AdminTelegramAnnounce";
import AdminTelegramGroups from "@/components/AdminTelegramGroups";
import AdminTelegramNotifications from "@/components/AdminTelegramNotifications";
import AdminTelegramContactLinks from "@/components/AdminTelegramContactLinks";
import { scrollToPageTop } from "@/lib/scroll";

interface AdminTelegramProps {
  onBack: () => void;embedded?: boolean;
}

const AdminTelegram = ({ onBack, embedded = false }: AdminTelegramProps) => {
  const [activeSection, setActiveSection] = useState<string>("home");

  const goToSection = (section: string) => {
    setActiveSection(section);
    scrollToPageTop();
  };

  const widgets: WidgetItem[] = [
    { id: "config", label: "Configuration", description: "Token, actions et guide", icon: Settings, onClick: () => goToSection("config") },
    { id: "users", label: "Utilisateurs", description: "Voir les utilisateurs Telegram", icon: Users, onClick: () => goToSection("users") },
    { id: "groups", label: "Canaux / Groupes", description: "Groupes et canaux du bot", icon: Users2, onClick: () => goToSection("groups") },
    { id: "announce", label: "Annonces", description: "Envoyer des messages groupés", icon: Megaphone, onClick: () => goToSection("announce") },
    { id: "welcome", label: "Message d'accueil", description: "Personnaliser le message de bienvenue", icon: MessageSquare, onClick: () => goToSection("welcome") },
    { id: "notifications", label: "Notifications Bot", description: "Notifs admin envoyées par le bot", icon: Bell, onClick: () => goToSection("notifications") },
    { id: "contacts", label: "Liens de contact", description: "Liens Telegram par catégorie boutique", icon: Link2, onClick: () => goToSection("contacts") },
  ];

  // Filter widgets based on read-only
  const visibleWidgets = false
    ? widgets.filter(w => !["users", "announce"].includes(w.id))
    : widgets;

  const goHome = () => goToSection("home");

  if (activeSection === "config") {
    return <AdminTelegramConfig onBack={goHome} />;
  }
  if (activeSection === "users") {
    return <AdminTelegramUsers onBack={goHome} />;
  }
  if (activeSection === "groups") {
    return <AdminTelegramGroups onBack={goHome} />;
  }
  if (activeSection === "announce") {
    return <AdminTelegramAnnounce onBack={goHome} />;
  }
  if (activeSection === "notifications") {
    return <AdminTelegramNotifications onBack={goHome} />;
  }
  if (activeSection === "contacts") {
    return <AdminTelegramContactLinks onBack={goHome} />;
  }
  if (activeSection === "welcome") {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={goHome} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <MessageSquare className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Message d'accueil</h2>
        </div>
        <AdminTelegramWelcome onShowTelegramUsers={() => setActiveSection("users")} />
      </div>
    );
  }

  return (
    <div className={embedded ? "" : "px-4 py-6 pb-28 max-w-2xl mx-auto"}>
      {!embedded && (
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Bot className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Telegram Bot</h2>
        </div>
      )}
      <DraggableWidgetGrid items={visibleWidgets} storageKey="admin_telegram_order" />
    </div>
  );
};

export default AdminTelegram;
