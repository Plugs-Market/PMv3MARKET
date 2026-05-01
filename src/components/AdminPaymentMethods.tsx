import { useEffect, useState } from "react";
import { ArrowLeft, CreditCard, Bitcoin, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";

interface PaymentMethod {
  id: string;
  code: string;
  label: string;
  is_enabled: boolean;
  sort_order: number;
}

const ICONS: Record<string, JSX.Element> = {
  btc: <div className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center"><Bitcoin size={20} className="text-orange-500" /></div>,
  ltc: <div className="w-10 h-10 rounded-full bg-blue-400/20 flex items-center justify-center"><span className="text-xl font-bold">Ł</span></div>,
  eth: <div className="w-10 h-10 rounded-full bg-indigo-400/20 flex items-center justify-center"><span className="text-xl font-bold">Ξ</span></div>,
  pcs: <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center"><CreditCard size={20} className="text-blue-500" /></div>,
};

const AdminPaymentMethods = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const isReadOnly = user?.grade === "Demo Admin";
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingCode, setUpdatingCode] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action: "list_payment_methods", session_token: token },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur de chargement");
    } else {
      setMethods(data.methods || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const toggle = async (m: PaymentMethod, value: boolean) => {
    if (isReadOnly) {
      toast.error("Mode démo : lecture seule");
      return;
    }
    setUpdatingCode(m.code);
    // optimistic
    setMethods((prev) => prev.map((x) => (x.code === m.code ? { ...x, is_enabled: value } : x)));
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action: "update_payment_method", session_token: token, code: m.code, is_enabled: value },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      // revert
      setMethods((prev) => prev.map((x) => (x.code === m.code ? { ...x, is_enabled: !value } : x)));
    } else {
      toast.success(value ? `${m.label} activé` : `${m.label} désactivé`);
    }
    setUpdatingCode(null);
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <CreditCard className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Modes de paiement</h2>
      </div>

      <p className="text-sm text-muted-foreground mb-4">
        Activez ou désactivez les modes de paiement disponibles pour le rechargement du solde.
      </p>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="animate-spin text-primary" size={24} />
        </div>
      ) : (
        <div className="space-y-3">
          {methods.map((m) => (
            <div
              key={m.id}
              className="p-4 rounded-xl bg-card card-neon-border flex items-center gap-4"
            >
              {ICONS[m.code] || <div className="w-10 h-10 rounded-full bg-muted" />}
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-foreground">{m.label}</p>
                <p className="text-xs text-muted-foreground">
                  {m.is_enabled ? "Disponible pour les utilisateurs" : "Masqué côté utilisateur"}
                </p>
              </div>
              {updatingCode === m.code ? (
                <Loader2 className="animate-spin text-primary" size={18} />
              ) : (
                <Switch
                  checked={m.is_enabled}
                  onCheckedChange={(v) => toggle(m, v)}
                  disabled={isReadOnly}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminPaymentMethods;
