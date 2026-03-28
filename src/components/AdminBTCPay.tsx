import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CreditCard, ArrowLeft, ExternalLink, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";

interface BTCPayConfig {
  server_url: string;
  store_id: string;
  api_key_masked: string;
  is_connected: boolean;
}

const AdminBTCPay = ({ onBack, isReadOnly = false }: { onBack: () => void; isReadOnly?: boolean }) => {
  const { user } = useAuth();
  const [config, setConfig] = useState<BTCPayConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const [serverUrl, setServerUrl] = useState("");
  const [storeId, setStoreId] = useState("");
  const [apiKey, setApiKey] = useState("");

  const getToken = () => localStorage.getItem("plugs_market_token");

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase.functions.invoke("admin-btcpay", {
        body: { action: "get_config", session_token: getToken() },
      });
      if (!error && data?.success) {
        setConfig(data.config);
        setServerUrl(data.config?.server_url || "");
        setStoreId(data.config?.store_id || "");
        setApiKey("");
      }
    } catch {
      toast.error("Erreur de chargement");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  const handleSave = async () => {
    if (!serverUrl.trim() || !storeId.trim()) {
      toast.error("URL du serveur et Store ID requis");
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-btcpay", {
        body: {
          action: "save_config",
          session_token: getToken(),
          server_url: serverUrl.trim().replace(/\/+$/, ""),
          store_id: storeId.trim(),
          api_key: apiKey.trim() || undefined,
        },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur de sauvegarde");
      } else {
        toast.success("Configuration sauvegardée");
        setApiKey("");
        await fetchConfig();
      }
    } catch {
      toast.error("Erreur de sauvegarde");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-btcpay", {
        body: { action: "test_connection", session_token: getToken() },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Connexion échouée");
      } else {
        toast.success("Connexion BTCPay réussie !");
        await fetchConfig();
      }
    } catch {
      toast.error("Erreur de test");
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnect = async () => {
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-btcpay", {
        body: { action: "disconnect", session_token: getToken() },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
      } else {
        toast.success("BTCPay déconnecté");
        setServerUrl("");
        setStoreId("");
        setApiKey("");
        await fetchConfig();
      }
    } catch {
      toast.error("Erreur");
    } finally {
      setSaving(false);
    }
  };

  if (user?.grade !== "Admin" && user?.grade !== "Demo Admin") return null;

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <CreditCard className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">BTCPay Server</h2>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="animate-spin text-primary" size={24} />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Status */}
          <div className="p-4 rounded-xl bg-card card-neon-border flex items-center gap-3">
            {config?.is_connected ? (
              <>
                <CheckCircle2 size={20} className="text-green-400" />
                <span className="text-sm font-semibold text-green-400">Connecté</span>
              </>
            ) : (
              <>
                <XCircle size={20} className="text-muted-foreground" />
                <span className="text-sm font-semibold text-muted-foreground">Non connecté</span>
              </>
            )}
          </div>

          {/* Config form */}
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">
                URL du serveur BTCPay
              </label>
              <Input
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://btcpay.example.com"
                disabled={isReadOnly}
                className="text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">
                Store ID
              </label>
              <Input
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
                placeholder="Store ID BTCPay"
                disabled={isReadOnly}
                className="text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">
                Clé API {config?.api_key_masked && `(actuelle: ${config.api_key_masked})`}
              </label>
              <Input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={config?.api_key_masked ? "Laisser vide pour conserver l'actuelle" : "Clé API BTCPay"}
                disabled={isReadOnly}
                type="password"
                className="text-sm"
              />
            </div>
          </div>

          {/* Actions */}
          {!isReadOnly && (
            <div className="flex flex-col gap-3">
              <Button onClick={handleSave} disabled={saving} className="w-full">
                {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
                Sauvegarder
              </Button>

              {config?.is_connected && (
                <>
                  <Button variant="outline" onClick={handleTest} disabled={testing} className="w-full">
                    {testing ? <Loader2 className="animate-spin mr-2" size={16} /> : <ExternalLink size={16} className="mr-2" />}
                    Tester la connexion
                  </Button>
                  <Button variant="destructive" onClick={handleDisconnect} disabled={saving} className="w-full">
                    Déconnecter
                  </Button>
                </>
              )}
            </div>
          )}

          {/* Info */}
          <div className="p-4 rounded-xl bg-secondary/50 border border-border">
            <p className="text-xs text-muted-foreground leading-relaxed">
              BTCPay Server permet d'accepter les paiements en Bitcoin et Litecoin directement sur votre boutique. 
              Configurez l'URL de votre instance BTCPay, le Store ID et la clé API pour activer les paiements crypto.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminBTCPay;
