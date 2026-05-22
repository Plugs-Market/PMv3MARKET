import { ArrowLeft, Wrench, Bot, Wallet, BarChart3, Puzzle, Database, MessageSquare, ScrollText, Sticker } from "lucide-react";
import { Button } from "@/components/ui/button";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";

interface AdminToolsProps {
  onBack: () => void;
  onNavigate?: (tab: string) => void;}

const AdminTools = ({ onBack, onNavigate }: AdminToolsProps) => {
  const widgets: WidgetItem[] = [
    { id: "telegram", label: "Bot Telegram", description: "Configurer le bot Telegram", icon: Bot, onClick: () => onNavigate?.("telegram") },
    { id: "chat", label: "Tchat Groupe", description: "Gérer le tchat communautaire", icon: MessageSquare, onClick: () => onNavigate?.("chat") },
    { id: "stickers", label: "Stickers & Emojis", description: "Packs stickers et emojis personnalisés", icon: Sticker, onClick: () => onNavigate?.("stickers") },
    { id: "wallet", label: "Wallet Bitcoin", description: "Gérer le portefeuille BTC", icon: Wallet, onClick: () => onNavigate?.("wallet") },
    { id: "ltcwallet", label: "Wallet Litecoin", description: "Gérer le portefeuille LTC", icon: Wallet, onClick: () => onNavigate?.("ltcwallet") },
    { id: "ethwallet", label: "Wallet Ethereum", description: "Gérer le portefeuille ETH", icon: Wallet, onClick: () => onNavigate?.("ethwallet") },
    { id: "stats", label: "Statistiques", description: "Vue d'ensemble des données", icon: BarChart3, onClick: () => onNavigate?.("stats") },
    { id: "plugins", label: "Plugins & API", description: "Webhooks, clés API & intégrations", icon: Puzzle, onClick: () => onNavigate?.("plugins") },
    { id: "database", label: "Base de données", description: "Exporter & importer les données", icon: Database, onClick: () => onNavigate?.("database") },
    { id: "changelogs", label: "Changelogs", description: "Notes de mise à jour du projet", icon: ScrollText, onClick: () => onNavigate?.("changelogs") },
  ];

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Wrench className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Outils</h2>
      </div>

      <DraggableWidgetGrid items={widgets} storageKey="admin_tools_order" />
    </div>
  );
};

export default AdminTools;
