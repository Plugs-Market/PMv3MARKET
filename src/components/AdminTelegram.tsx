import { useState } from "react";
import { ArrowLeft, Bot, Settings, Zap, BookOpen, MessageSquare, Users, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import AdminTelegramConfig from "@/components/AdminTelegramConfig";
import AdminTelegramActions from "@/components/AdminTelegramActions";
import AdminTelegramGuide from "@/components/AdminTelegramGuide";
import AdminTelegramWelcome from "@/components/AdminTelegramWelcome";
import AdminTelegramUsers from "@/components/AdminTelegramUsers";
import AdminTelegramAnnounce from "@/components/AdminTelegramAnnounce";

interface AdminTelegramProps {
  onBack: () => void;
  isReadOnly?: boolean;
  embedded?: boolean;
}

const AdminTelegram = ({ onBack, isReadOnly = false, embedded = false }: AdminTelegramProps) => {
  const [activeSection, setActiveSection] = useState<string>("home");

  const widgets: WidgetItem[] = [
    { id: "config", label: "Configuration", description: "Token et connexion du bot", icon: Settings, onClick: () => setActiveSection("config") },
    { id: "actions", label: "Actions", description: "Tester et ouvrir le bot", icon: Zap, onClick: () => setActiveSection("actions") },
    { id: "users", label: "Utilisateurs", description: "Voir les utilisateurs Telegram", icon: Users, onClick: () => setActiveSection("users") },
    { id: "announce", label: "Annonces", description: "Envoyer des messages groupés", icon: Megaphone, onClick: () => setActiveSection("announce") },
    { id: "welcome", label: "Message d'accueil", description: "Personnaliser le message de bienvenue", icon: MessageSquare, onClick: () => setActiveSection("welcome") },
    { id: "guide", label: "Guide", description: "Comment configurer le bot", icon: BookOpen, onClick: () => setActiveSection("guide") },
  ];

  // Filter widgets based on read-only
  const visibleWidgets = isReadOnly
    ? widgets.filter(w => !["users", "announce"].includes(w.id))
    : widgets;

  const goHome = () => setActiveSection("home");

  if (activeSection === "config") {
    return <AdminTelegramConfig onBack={goHome} isReadOnly={isReadOnly} />;
  }
  if (activeSection === "actions") {
    return <AdminTelegramActions onBack={goHome} />;
  }
  if (activeSection === "users") {
    return <AdminTelegramUsers onBack={goHome} isReadOnly={isReadOnly} />;
  }
  if (activeSection === "announce") {
    return <AdminTelegramAnnounce onBack={goHome} />;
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
        <AdminTelegramWelcome onShowTelegramUsers={() => setActiveSection("users")} isReadOnly={isReadOnly} />
      </div>
    );
  }
  if (activeSection === "guide") {
    return <AdminTelegramGuide onBack={goHome} />;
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
