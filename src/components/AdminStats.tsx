import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft, RefreshCw, Users, ShoppingCart, Package, Bot,
  MessageCircle, Star, TrendingUp, Wallet, BarChart3, Activity,
  FolderTree, HelpCircle, ArrowUpRight, ArrowDownRight,
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area } from "recharts";
import { toast } from "sonner";

interface Stats {
  users: {
    total: number; admins: number; demoAdmins: number; members: number;
    totalBalance: number; avgBalance: number; last7d: number; last30d: number;
    monthly: { month: string; count: number }[];
  };
  orders: {
    total: number; byStatus: Record<string, number>;
    totalRevenue: number; avgValue: number; totalItemsSold: number;
    last7d: number; last30d: number;
    monthly: { month: string; count: number; revenue: number }[];
  };
  products: { total: number; byType: Record<string, number>; categories: number; subcategories: number };
  telegram: { totalUsers: number; banned: number; totalMessages: number; newLast7d: number };
  tickets: { total: number; byStatus: Record<string, number> };
  reviews: { total: number; avgRating: number };
  misc: { activeCarts: number; faqItems: number };
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  en_attente: "En attente", payee: "Payée", livree: "Livrée", annulee: "Annulée", completed: "Complétée",
};

const TICKET_STATUS_LABELS: Record<string, string> = {
  open: "Ouvert", closed: "Fermé", resolved: "Résolu",
};

const StatCard = ({ icon: Icon, label, value, sub, trend }: {
  icon: typeof Users; label: string; value: string | number; sub?: string; trend?: "up" | "down" | null;
}) => (
  <div className="p-4 rounded-xl bg-card card-neon-border space-y-2">
    <div className="flex items-center justify-between">
      <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center">
        <Icon size={18} className="text-primary" />
      </div>
      {trend === "up" && <ArrowUpRight size={16} className="text-green-400" />}
      {trend === "down" && <ArrowDownRight size={16} className="text-destructive" />}
    </div>
    <p className="text-2xl font-bold text-foreground">{value}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
    {sub && <p className="text-[10px] text-primary">{sub}</p>}
  </div>
);

const MiniList = ({ title, items }: { title: string; items: { label: string; value: number }[] }) => (
  <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
    <p className="text-sm font-semibold text-foreground">{title}</p>
    <div className="space-y-2">
      {items.map((item) => (
        <div key={item.label} className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">{item.label}</span>
          <span className="text-xs font-bold text-foreground">{item.value}</span>
        </div>
      ))}
    </div>
  </div>
);

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg bg-card border border-border p-2 text-xs shadow-lg">
      <p className="font-semibold text-foreground mb-1">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} className="text-muted-foreground">
          {p.name}: <span className="text-primary font-bold">{p.value}</span>
        </p>
      ))}
    </div>
  );
};

const AdminStats = ({ onBack }: { onBack: () => void }) => {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchStats = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-stats", {
        body: { session_token: token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setStats(data.stats);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchStats(); }, []);

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <BarChart3 className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Statistiques</h2>
        </div>
        <Button variant="ghost" size="icon" onClick={fetchStats}>
          <RefreshCw size={16} />
        </Button>
      </div>

      {loading || !stats ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : (
        <div className="space-y-6">
          {/* Users overview */}
          <div>
            <p className="text-xs font-bold uppercase text-muted-foreground mb-3 tracking-wider">Utilisateurs</p>
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={Users} label="Total inscrits" value={stats.users.total} sub={`+${stats.users.last7d} (7j) · +${stats.users.last30d} (30j)`} trend={stats.users.last7d > 0 ? "up" : null} />
              <StatCard icon={Wallet} label="Solde total" value={`${stats.users.totalBalance.toFixed(2)} €`} sub={`Moy. ${stats.users.avgBalance.toFixed(2)} €`} />
            </div>

            <div className="mt-3">
              <MiniList title="Répartition par grade" items={[
                { label: "Membres", value: stats.users.members },
                { label: "Admins", value: stats.users.admins },
                { label: "Demo Admins", value: stats.users.demoAdmins },
              ]} />
            </div>

            {stats.users.monthly.length > 0 && (
              <div className="mt-3 p-4 rounded-xl bg-card card-neon-border">
                <p className="text-sm font-semibold text-foreground mb-3">Inscriptions (6 mois)</p>
                <ResponsiveContainer width="100%" height={150}>
                  <BarChart data={stats.users.monthly}>
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                    <YAxis hide allowDecimals={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="count" name="Inscrits" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Orders */}
          <div>
            <p className="text-xs font-bold uppercase text-muted-foreground mb-3 tracking-wider">Commandes</p>
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={ShoppingCart} label="Total commandes" value={stats.orders.total} sub={`+${stats.orders.last7d} (7j) · +${stats.orders.last30d} (30j)`} trend={stats.orders.last7d > 0 ? "up" : null} />
              <StatCard icon={TrendingUp} label="Chiffre d'affaires" value={`${stats.orders.totalRevenue.toFixed(2)} €`} sub={`Panier moy. ${stats.orders.avgValue.toFixed(2)} €`} />
              <StatCard icon={Package} label="Articles vendus" value={stats.orders.totalItemsSold} />
              <StatCard icon={Activity} label="Paniers actifs" value={stats.misc.activeCarts} />
            </div>

            <div className="mt-3">
              <MiniList title="Commandes par statut" items={
                Object.entries(stats.orders.byStatus).map(([k, v]) => ({
                  label: ORDER_STATUS_LABELS[k] || k, value: v,
                }))
              } />
            </div>

            {stats.orders.monthly.length > 0 && (
              <div className="mt-3 p-4 rounded-xl bg-card card-neon-border">
                <p className="text-sm font-semibold text-foreground mb-3">Revenus (6 mois)</p>
                <ResponsiveContainer width="100%" height={150}>
                  <AreaChart data={stats.orders.monthly}>
                    <defs>
                      <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                    <YAxis hide />
                    <Tooltip content={<CustomTooltip />} />
                    <Area type="monotone" dataKey="revenue" name="Revenus €" stroke="hsl(var(--primary))" fill="url(#revenueGrad)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Products */}
          <div>
            <p className="text-xs font-bold uppercase text-muted-foreground mb-3 tracking-wider">Catalogue</p>
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={Package} label="Produits" value={stats.products.total} />
              <StatCard icon={FolderTree} label="Menus / Sous-cat." value={`${stats.products.categories} / ${stats.products.subcategories}`} />
            </div>
            {Object.keys(stats.products.byType).length > 0 && (
              <div className="mt-3">
                <MiniList title="Produits par type" items={
                  Object.entries(stats.products.byType).map(([k, v]) => ({ label: k, value: v }))
                } />
              </div>
            )}
          </div>

          {/* Telegram */}
          <div>
            <p className="text-xs font-bold uppercase text-muted-foreground mb-3 tracking-wider">Telegram</p>
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={Bot} label="Utilisateurs Telegram" value={stats.telegram.totalUsers} sub={`+${stats.telegram.newLast7d} (7j)`} trend={stats.telegram.newLast7d > 0 ? "up" : null} />
              <StatCard icon={MessageCircle} label="Messages total" value={stats.telegram.totalMessages} sub={`${stats.telegram.banned} bannis`} />
            </div>
          </div>

          {/* Tickets & Reviews */}
          <div>
            <p className="text-xs font-bold uppercase text-muted-foreground mb-3 tracking-wider">Support & Avis</p>
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={MessageCircle} label="Tickets support" value={stats.tickets.total} />
              <StatCard icon={Star} label="Avis clients" value={stats.reviews.total} sub={stats.reviews.avgRating > 0 ? `Note moy. ${stats.reviews.avgRating}/5` : undefined} />
            </div>
            {Object.keys(stats.tickets.byStatus).length > 0 && (
              <div className="mt-3">
                <MiniList title="Tickets par statut" items={
                  Object.entries(stats.tickets.byStatus).map(([k, v]) => ({
                    label: TICKET_STATUS_LABELS[k] || k, value: v,
                  }))
                } />
              </div>
            )}
          </div>

          {/* Misc */}
          <div>
            <p className="text-xs font-bold uppercase text-muted-foreground mb-3 tracking-wider">Divers</p>
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={HelpCircle} label="Articles FAQ" value={stats.misc.faqItems} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminStats;
