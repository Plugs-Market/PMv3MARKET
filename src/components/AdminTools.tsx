import { ArrowLeft, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AdminToolsProps {
  onBack: () => void;
  isReadOnly?: boolean;
}

const AdminTools = ({ onBack, isReadOnly = false }: AdminToolsProps) => {
  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Wrench className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Outils</h2>
      </div>

      <p className="text-muted-foreground text-sm text-center py-12">
        Les outils de gestion seront listés ici.
      </p>
    </div>
  );
};

export default AdminTools;
