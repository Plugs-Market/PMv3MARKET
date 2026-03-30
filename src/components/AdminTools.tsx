import { ArrowLeft, Wrench, Bot, Wallet, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AdminToolsProps {
  onBack: () => void;
  onNavigate?: (tab: string) => void;
  isReadOnly?: boolean;
}

const AdminTools = ({ onBack, onNavigate, isReadOnly = false }: AdminToolsProps) => {
  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Wrench className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Outils</h2>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => onNavigate?.("telegram")}
          className="p-5 rounded-xl bg-card card-neon-border flex flex-col gap-3 text-left hover:neon-glow transition-shadow"
        >
          <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center">
            <Bot size={20} className="text-primary" />
          </div>
          <span className="text-sm font-semibold text-foreground">Bot Telegram</span>
          <span className="text-xs text-muted-foreground">Configurer le bot Telegram</span>
        </button>

        <button
          onClick={() => onNavigate?.("wallet")}
          className="p-5 rounded-xl bg-card card-neon-border flex flex-col gap-3 text-left hover:neon-glow transition-shadow"
        >
          <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center">
            <Wallet size={20} className="text-primary" />
          </div>
          <span className="text-sm font-semibold text-foreground">Wallet Bitcoin</span>
          <span className="text-xs text-muted-foreground">Gérer le portefeuille BTC</span>
        </button>

        <button
          onClick={() => onNavigate?.("stats")}
          className="p-5 rounded-xl bg-card card-neon-border flex flex-col gap-3 text-left hover:neon-glow transition-shadow"
        >
          <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center">
            <BarChart3 size={20} className="text-primary" />
          </div>
          <span className="text-sm font-semibold text-foreground">Statistiques</span>
          <span className="text-xs text-muted-foreground">Vue d'ensemble des données</span>
        </button>
      </div>
    </div>
  );
};

export default AdminTools;
