import { useEffect, useState } from "react";
import { adminUsersInvoke } from "@/lib/users/users-admin-client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Wallet, Globe, Send, Fingerprint, Copy, Loader2, User as UserIcon, Euro, ShoppingBag, Package, Sparkles, Users } from "lucide-react";
import { toast } from "sonner";
import { shopInvoke } from "@/lib/shop/shop-admin-client";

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
      adminUsersInvoke({ body: { action: "list_users", session_token: token } }),
      shopInvoke({ body: { action: "user_order_history", session_token: token, target_user_id: userId } }),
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
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm min-w-0 box-border p-4 max-h-[85vh] overflow-y-auto overflow-x-hidden [&_*]:min-w-0">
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
          <div className="space-y-3 text-xs min-w-0 max-w-full">
            <div className="flex flex-col min-[360px]:flex-row items-start justify-between gap-2 min-w-0 max-w-full">
              <div className="min-w-0 max-w-full flex-1">
                <p className="font-semibold text-foreground text-sm break-words leading-tight">{user.username}</p>
                <p className="text-[11px] text-muted-foreground">
                  Inscrit le {new Date(user.created_at).toLocaleDateString("fr-FR")}
                </p>
              </div>
              <div className="flex flex-wrap gap-1 justify-start min-[360px]:justify-end max-w-full min-[360px]:max-w-[55%]">
                {grades.map((g) => (
                  <span key={g} className={`max-w-full px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border whitespace-normal break-words text-center leading-tight ${GRADE_COLORS[g] || GRADE_COLORS.membre}`}>
                    {g}
                  </span>
                ))}
              </div>

            </div>

            <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-1.5 min-w-0 max-w-full">
              <div className="flex items-center gap-1.5 py-2 px-2 rounded-lg bg-secondary/50 min-w-0 max-w-full overflow-hidden">
                <Wallet size={13} className="text-primary shrink-0" />
                <span className="font-semibold text-[12px] break-words leading-tight">{Number(user.balance_eur).toFixed(2)} €</span>
              </div>
              <div className="flex items-center gap-1.5 py-2 px-2 rounded-lg bg-amber-500/10 border border-amber-500/30 min-w-0 max-w-full overflow-hidden">
                <Sparkles size={13} className="text-amber-400 shrink-0" />
                <span className="font-semibold text-[12px] text-amber-300 break-words leading-tight">{pointsBalance} pts</span>
              </div>
              <div className="flex items-center gap-1.5 py-2 px-2 rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/30 min-w-0 max-w-full overflow-hidden">
                <Users size={13} className="text-fuchsia-400 shrink-0" />
                <span className="font-semibold text-[12px] text-fuchsia-300 break-words leading-tight">{referralCount}</span>
              </div>
            </div>

            {user.telegram_id && (
              <div className="flex flex-wrap items-center gap-2 py-1.5 px-3 rounded-lg bg-sky-500/10 border border-sky-500/30 max-w-full overflow-hidden">
                <Send size={12} className="text-sky-400 shrink-0" />
                <span className="text-[11px] text-sky-300 font-semibold">Telegram</span>
                <span className="font-mono text-[11px] break-all">{user.telegram_id}</span>
              </div>
            )}

            <div className="py-2 px-3 rounded-lg bg-secondary/30 space-y-2 max-w-full overflow-hidden">
              {user.last_ip && (
                <div className="flex flex-wrap items-center gap-2 max-w-full">
                  <Globe size={12} className="text-primary shrink-0" />
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground shrink-0">IP</span>
                  <span className="font-mono text-foreground break-all flex-1">{user.last_ip}</span>
                  <button onClick={() => copy(user.last_ip!, "IP")} className="text-muted-foreground hover:text-primary shrink-0">
                    <Copy size={11} />
                  </button>
                </div>
              )}
              {user.fp_combined_hash && (
                <div className="flex flex-wrap items-center gap-2 max-w-full">
                  <Fingerprint size={12} className="text-primary shrink-0" />
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground shrink-0">FP</span>
                  <span className="font-mono text-foreground break-all flex-1">
                    {user.fp_combined_hash.slice(0, 10)}…{user.fp_combined_hash.slice(-4)}
                  </span>
                  <button onClick={() => copy(user.fp_combined_hash!, "Fingerprint")} className="text-muted-foreground hover:text-primary shrink-0">
                    <Copy size={11} />
                  </button>
                </div>
              )}
            </div>



            <p className="text-[10px] text-muted-foreground font-mono break-all">
              ID: {user.id}
            </p>

            {/* Stats boutique */}
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2 pt-2 border-t border-border max-w-full">
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border flex items-center gap-2 max-w-full overflow-hidden">
                <Euro size={14} className="text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Dépensé</p>
                  <p className="text-sm font-bold text-primary break-words leading-tight">{totalSpent.toFixed(2)} €</p>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border flex items-center gap-2 max-w-full overflow-hidden">
                <ShoppingBag size={14} className="text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Commandes</p>
                  <p className="text-sm font-bold text-primary break-words leading-tight">{orderCount}</p>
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
                    <div key={o.id} className="p-2 rounded-lg bg-secondary/30 border border-border/50 text-[11px] max-w-full overflow-hidden">
                      <div className="flex flex-wrap items-center gap-2 mb-1 max-w-full">
                        <span className="text-muted-foreground shrink-0">
                          {new Date(o.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" })}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border whitespace-normal break-words ${STATUS_STYLE[o.status] || "border-border text-muted-foreground"}`}>
                          {STATUS_LABEL[o.status] || o.status}
                        </span>
                        <span className="font-bold text-primary break-words leading-tight">{Number(o.total).toFixed(2)} €</span>
                      </div>
                      {o.items.slice(0, 3).map((it) => (
                        <p key={it.id} className="text-foreground/80 break-words whitespace-normal leading-snug">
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
