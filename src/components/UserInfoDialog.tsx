import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Wallet, Globe, Monitor, Send, Fingerprint, Copy, Loader2, User as UserIcon, Euro, ShoppingBag, Package } from "lucide-react";
import { toast } from "sonner";

interface Props {
  userId: string | null;
  onClose: () => void;
}

interface UserInfo {
  id: string;
  username: string;
  created_at: string;
  grades?: string[];
  grade?: string;
  balance_eur: number;
  telegram_id?: string | null;
  last_ip?: string | null;
  last_user_agent?: string | null;
  fp_combined_hash?: string | null;
  device_hash?: string | null;
}

const copy = (v: string, label: string) => {
  navigator.clipboard.writeText(v).then(() => toast.success(`${label} copié`));
};

const GRADE_COLORS: Record<string, string> = {
  admin: "bg-primary/15 text-primary border-primary/40",
  clients: "bg-green-500/15 text-green-400 border-green-500/40",
  membre: "bg-secondary text-muted-foreground border-border",
};

const UserInfoDialog = ({ userId, onClose }: Props) => {
  const [loading, setLoading] = useState(false);
  const [user, setUser] = useState<UserInfo | null>(null);

  useEffect(() => {
    if (!userId) { setUser(null); return; }
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    setLoading(true);
    supabase.functions
      .invoke("admin-users", { body: { action: "list_users", session_token: token } })
      .then(({ data, error }) => {
        if (error || !data?.success) {
          toast.error("Erreur de chargement");
          return;
        }
        const found = (data.users || []).find((u: UserInfo) => u.id === userId);
        setUser(found || null);
        if (!found) toast.error("Utilisateur introuvable");
      })
      .finally(() => setLoading(false));
  }, [userId]);

  const grades = user?.grades?.length ? user.grades : user?.grade ? [user.grade] : ["membre"];

  return (
    <Dialog open={!!userId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[92vw] max-w-sm p-4 max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm">
            <UserIcon size={14} className="text-primary" />
            Infos utilisateur
          </DialogTitle>
        </DialogHeader>

        {loading && (
          <div className="flex justify-center py-8">
            <Loader2 className="animate-spin text-primary" size={20} />
          </div>
        )}

        {!loading && user && (
          <div className="space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-foreground truncate text-sm">{user.username}</p>
                <p className="text-[11px] text-muted-foreground">
                  Inscrit le {new Date(user.created_at).toLocaleDateString("fr-FR")}
                </p>
              </div>
              <div className="flex flex-wrap gap-1 justify-end">
                {grades.map((g) => (
                  <span key={g} className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${GRADE_COLORS[g] || GRADE_COLORS.membre}`}>
                    {g}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 py-2 px-3 rounded-lg bg-secondary/50">
              <Wallet size={14} className="text-primary" />
              <span className="font-medium">{Number(user.balance_eur).toFixed(2)} €</span>
            </div>

            {user.telegram_id && (
              <div className="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-sky-500/10 border border-sky-500/30">
                <Send size={12} className="text-sky-400" />
                <span className="text-[11px] text-sky-300 font-semibold">Telegram</span>
                <span className="font-mono text-[11px] truncate">{user.telegram_id}</span>
              </div>
            )}

            <div className="py-2 px-3 rounded-lg bg-secondary/30 space-y-2">
              {user.last_ip && (
                <div className="flex items-center gap-2">
                  <Globe size={12} className="text-primary" />
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">IP</span>
                  <span className="font-mono text-foreground truncate flex-1">{user.last_ip}</span>
                  <button onClick={() => copy(user.last_ip!, "IP")} className="text-muted-foreground hover:text-primary">
                    <Copy size={11} />
                  </button>
                </div>
              )}
              {user.fp_combined_hash && (
                <div className="flex items-center gap-2">
                  <Fingerprint size={12} className="text-primary" />
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">FP</span>
                  <span className="font-mono text-foreground truncate flex-1">
                    {user.fp_combined_hash.slice(0, 10)}…{user.fp_combined_hash.slice(-4)}
                  </span>
                  <button onClick={() => copy(user.fp_combined_hash!, "Fingerprint")} className="text-muted-foreground hover:text-primary">
                    <Copy size={11} />
                  </button>
                </div>
              )}
              {user.last_user_agent && (
                <div className="flex items-start gap-2">
                  <Monitor size={12} className="text-muted-foreground mt-0.5" />
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">UA</span>
                  <span className="text-foreground/80 text-[10px] break-all flex-1">{user.last_user_agent}</span>
                </div>
              )}
            </div>

            <p className="text-[10px] text-muted-foreground font-mono break-all">
              ID: {user.id}
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default UserInfoDialog;
