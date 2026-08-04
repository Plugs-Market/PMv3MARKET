import { ArrowLeft, Wrench, Bot, BarChart3, Database, ScrollText, MessageSquare, RefreshCw, KeyRound, PlugZap } from "lucide-react";

import { Button } from "@/components/ui/button";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";

interface AdminToolsProps {
  onBack: () => void;
  onNavigate?: (tab: string) => void;}

const AdminTools = ({ onBack, onNavigate }: AdminToolsProps) => {
  const widgets: WidgetItem[] = [
    { id: "telegram", label: "Bot Telegram", description: "Configurer le bot Telegram", icon: Bot, onClick: () => onNavigate?.("telegram") },
    { id: "discord", label: "Bot Discord", description: "Configurer le bot Discord", icon: MessageSquare, onClick: () => onNavigate?.("discord") },
    { id: "stats", label: "Statistiques", description: "Vue d'ensemble des données", icon: BarChart3, onClick: () => onNavigate?.("stats") },
    { id: "database", label: "Base de données", description: "Exporter & importer les données", icon: Database, onClick: () => onNavigate?.("database") },
    { id: "sync", label: "Sync Remix", description: "Copier le workflow GitHub Actions", icon: RefreshCw, onClick: () => onNavigate?.("sync") },
    { id: "changelogs", label: "Changelogs", description: "Notes de mise à jour du projet", icon: ScrollText, onClick: () => onNavigate?.("changelogs") },
    { id: "api_credentials", label: "Clés API", description: "Gérer les tokens Bitrefill / Kinguin / CBD'Eau (chiffré AES)", icon: KeyRound, onClick: () => onNavigate?.("api_credentials") },
    { id: "reseller_source", label: "Clé API Revendeur", description: "Connecter une boutique fournisseur (clé rsk_live_…)", icon: PlugZap, onClick: () => onNavigate?.("reseller_source") },
    { id: "mcp", label: "Serveur MCP", description: "Lien de connexion pour les assistants IA", icon: Bot, onClick: () => onNavigate?.("mcp") },


  ];


  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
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
