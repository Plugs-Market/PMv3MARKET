import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Wallet, Globe, Send, Fingerprint, Copy, Loader2, User as UserIcon, Euro, ShoppingBag, Package, Sparkles, Users } from "lucide-react";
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

interface UserOrder {
  id: string;
  total: number;
  status: string;
  created_at: string;
  payment_method?: string | null;
  items: { id: string; product_name: string; variant_label: string | null; quantity: number; price: number }[];
}

const STATUS_STYLE: Record<string, string> = {
  en_attente: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  payee: "bg-sky-500/15 text-sky-400 border-sky-500/30",
  livree: "bg-green-500/15 text-green-400 border-green-500/30",
  annulee: "bg-destructive/15 text-destructive border-destructive/30",
};
const STATUS_LABEL: Record<string, string> = {
  en_attente: "En attente", payee: "Payée", livree: "Livrée", annulee: "Annulée",
};

const UserInfoDialog = ({ userId, onClose }: Props) => {
  const [loading, setLoading] = useState(false);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [orders, setOrders] = useState<UserOrder[]>([]);
  const [totalSpent, setTotalSpent] = useState(0);
  const [orderCount, setOrderCount] = useState(0);
  const [pointsBalance, setPointsBalance] = useState(0);
  const [referralCount, setReferralCount] = useState(0);


  useEffect(() => {
    if (!userId) { setUser(null); setOrders([]); setTotalSpent(0); setOrderCount(0); setPointsBalance(0); setReferralCount(0); return; }
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    setLoading(true);
    Promise.all([
      supabase.functions.invoke("admin-users", { body: { action: "list_users", session_token: token } }),
      supabase.functions.invoke("admin-shop", { body: { action: "user_order_history", session_token: token, target_user_id: userId } }),
    ])
      .then(([usersRes, ordersRes]) => {
        const u = usersRes.data?.success ? (usersRes.data.users || []).find((x: UserInfo) => x.id === userId) : null;
        setUser(u || null);
        if (!u) toast.error("Utilisateur introuvable");
        if (ordersRes.data?.success) {
          setOrders(ordersRes.data.orders || []);
          setTotalSpent(Number(ordersRes.data.total_spent || 0));
          setOrderCount(Number(ordersRes.data.order_count || 0));
          setPointsBalance(Number(ordersRes.data.points_balance || 0));
          setReferralCount(Number(ordersRes.data.referral_count || 0));
        }
      })

      .finally(() => setLoading(false));
  }, [userId]);

  const grades = user?.grades?.length ? user.grades : user?.grade ? [user.grade] : ["membre"];

  return (
    <Dialog open={!!userId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[92vw] max-w-sm p-4 max-h-[85vh] overflow-y-auto overflow-x-hidden">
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
              <div className="flex flex-wrap gap-1 justify-end max-w-[55%] shrink-0">
                {grades.map((g) => (
                  <span key={g} className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border whitespace-nowrap ${GRADE_COLORS[g] || GRADE_COLORS.membre}`}>
                    {g}
                  </span>
                ))}
              </div>

            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <div className="flex items-center gap-1.5 py-2 px-2 rounded-lg bg-secondary/50 min-w-0">
                <Wallet size={13} className="text-primary shrink-0" />
                <span className="font-semibold text-[12px] truncate">{Number(user.balance_eur).toFixed(2)} €</span>
              </div>
              <div className="flex items-center gap-1.5 py-2 px-2 rounded-lg bg-amber-500/10 border border-amber-500/30 min-w-0">
                <Sparkles size={13} className="text-amber-400 shrink-0" />
                <span className="font-semibold text-[12px] text-amber-300 truncate">{pointsBalance} pts</span>
              </div>
              <div className="flex items-center gap-1.5 py-2 px-2 rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/30 min-w-0">
                <Users size={13} className="text-fuchsia-400 shrink-0" />
                <span className="font-semibold text-[12px] text-fuchsia-300 truncate">{referralCount}</span>
              </div>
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
            </div>



            <p className="text-[10px] text-muted-foreground font-mono break-all">
              ID: {user.id}
            </p>

            {/* Stats boutique */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border">
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border flex items-center gap-2">
                <Euro size={14} className="text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Dépensé</p>
                  <p className="text-sm font-bold text-primary">{totalSpent.toFixed(2)} €</p>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border flex items-center gap-2">
                <ShoppingBag size={14} className="text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Commandes</p>
                  <p className="text-sm font-bold text-primary">{orderCount}</p>
                </div>
              </div>
            </div>

            {/* Listing commandes */}
            {orders.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Package size={11} /> Historique ({orders.length})
                </p>
                <div className="space-y-1.5">
                  {orders.map((o) => (
                    <div key={o.id} className="p-2 rounded-lg bg-secondary/30 border border-border/50 text-[11px]">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-muted-foreground">
                          {new Date(o.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" })}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border ${STATUS_STYLE[o.status] || "border-border text-muted-foreground"}`}>
                          {STATUS_LABEL[o.status] || o.status}
                        </span>
                        <span className="ml-auto font-bold text-primary">{Number(o.total).toFixed(2)} €</span>
                      </div>
                      {o.items.slice(0, 3).map((it) => (
                        <p key={it.id} className="text-foreground/80 truncate">
                          ×{it.quantity} {it.product_name}{it.variant_label ? ` — ${it.variant_label}` : ""}
                        </p>
                      ))}
                      {o.items.length > 3 && (
                        <p className="text-muted-foreground italic">+ {o.items.length - 3} autre(s)</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default UserInfoDialog;
