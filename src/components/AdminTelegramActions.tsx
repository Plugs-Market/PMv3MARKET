import { useState, useEffect } from "react";
import { ArrowLeft, Zap, Send, RefreshCw, Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const AdminTelegramActions = ({ onBack }: { onBack: () => void }) => {
  const [testLoading, setTestLoading] = useState(false);
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const sessionToken = localStorage.getItem("plugs_market_token");

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.functions.invoke("admin-telegram", {
          body: { action: "get_config", session_token: sessionToken },
        });
        if (data?.config?.bot_username) setBotUsername(data.config.bot_username);
      } catch {}
    })();
  }, []);

  const handleTestBot = async () => {
    setTestLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "test_bot", session_token: sessionToken },
      });
      if (error || data?.error) { toast.error(data?.error || "Le bot ne répond pas"); return; }
      toast.success("Le bot fonctionne correctement !");
    } catch { toast.error("Erreur de test"); }
    finally { setTestLoading(false); }
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Zap className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Actions</h2>
      </div>

      <Card className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Actions disponibles</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button variant="outline" onClick={handleTestBot} disabled={testLoading} className="w-full justify-start">
            {testLoading ? <RefreshCw size={16} className="animate-spin" /> : <Send size={16} />}
            Tester la connexion
          </Button>
          {botUsername && (
            <a href={`https://t.me/${botUsername}`} target="_blank" rel="noopener noreferrer" className="block">
              <Button variant="outline" className="w-full justify-start">
                <Bot size={16} />
                Ouvrir @{botUsername} sur Telegram
              </Button>
            </a>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminTelegramActions;
