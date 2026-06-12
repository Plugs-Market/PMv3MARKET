import { ArrowLeft, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface Props { guildId: string; guildName: string; onBack: () => void; }

const AdminDiscordAutoMod = ({ guildId, guildName, onBack }: Props) => {
  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ShieldAlert className="text-primary" size={22} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Auto-Modération</h2>
      </div>

      <Card className="bg-card card-neon-border">
        <CardContent className="p-4 space-y-2 text-sm text-muted-foreground">
          <p className="font-semibold text-foreground">{guildName}</p>
          <p className="text-xs font-mono opacity-70">ID : {guildId}</p>
          <p className="pt-3">
            Cette section accueillera bientôt la configuration de l'auto-modération
            (mots interdits, anti-spam, anti-liens, sanctions automatiques…).
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminDiscordAutoMod;
