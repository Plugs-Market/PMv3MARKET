import { ArrowLeft, Boxes } from "lucide-react";
import { Button } from "@/components/ui/button";

const AdminStocks = ({ onBack }: { onBack: () => void }) => {
  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Boxes className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Gestion des stocks</h2>
      </div>

      <div className="rounded-xl bg-card card-neon-border p-8 text-center">
        <Boxes className="mx-auto mb-3 text-muted-foreground" size={40} />
        <p className="text-sm text-muted-foreground">
          Page vierge — en attente des spécifications.
        </p>
      </div>
    </div>
  );
};

export default AdminStocks;
