import { ArrowLeft, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const AdminTelegramGuide = ({ onBack }: { onBack: () => void }) => {
  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <BookOpen className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Guide</h2>
      </div>

      <Card className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Guide de configuration</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Ouvrez Telegram et cherchez <span className="text-primary">@BotFather</span></li>
            <li>Envoyez la commande <code className="text-primary">/newbot</code></li>
            <li>Suivez les instructions pour créer votre bot</li>
            <li>Copiez le token fourni et collez-le dans la section Configuration</li>
            <li>Cliquez sur "Connecter" pour lier le bot</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminTelegramGuide;
