import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BarChart3, TrendingUp, ShoppingBag, Euro, Calendar, Package, Loader2 } from "lucide-react";


interface VariantBreakdown {
  label: string;
  qty: number;
  revenue: number;
}

export interface ProductStats {
  totalQty: number;
  totalRevenue: number;
  ordersCount: number;
  avgOrderValue: number;
  last30d: { qty: number; revenue: number };
  lastOrderAt: string | null;
  monthly: { month: string; qty: number; revenue: number }[];
  variants: VariantBreakdown[];
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  productName: string;
  loading: boolean;
  stats: ProductStats | null;
  publicView?: boolean;
}

const ProductStatsDialog = ({ open, onOpenChange, productName, loading, stats, publicView = false }: Props) => {
  const maxQty = stats ? Math.max(1, ...stats.monthly.map((m) => m.qty)) : 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BarChart3 size={18} className="text-primary" />
            Statistiques de vente
          </DialogTitle>
          <p className="text-xs text-muted-foreground truncate">{productName}</p>
        </DialogHeader>

        {loading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="animate-spin text-primary" />
          </div>
        )}

        {!loading && !stats && (
          <p className="text-sm text-muted-foreground py-8 text-center">Aucune donnée</p>
        )}

        {!loading && stats && publicView && (
          <div className="py-6 flex flex-col items-center gap-2">
            <div className="rounded-2xl border border-primary/40 bg-primary/5 px-6 py-5 flex flex-col items-center gap-1">
              <ShoppingBag size={20} className="text-primary" />
              <p className="text-3xl font-bold text-primary">{stats.totalQty}</p>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {stats.totalQty > 1 ? "fois vendu" : "fois vendu"}
              </p>
            </div>
          </div>
        )}

        {!loading && stats && !publicView && (

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <StatCard icon={<ShoppingBag size={14} />} label="Unités vendues" value={stats.totalQty.toString()} />
              <StatCard icon={<Euro size={14} />} label="CA total" value={`${stats.totalRevenue.toFixed(2)} €`} accent />
              <StatCard icon={<Package size={14} />} label="Commandes" value={stats.ordersCount.toString()} />
              <StatCard icon={<TrendingUp size={14} />} label="Panier moyen" value={`${stats.avgOrderValue.toFixed(2)} €`} />
            </div>

            <div className="rounded-xl border border-border bg-secondary/30 p-3 space-y-1">
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Calendar size={12} /> 30 derniers jours
              </p>
              <p className="text-sm font-semibold text-foreground">
                {stats.last30d.qty} unités · <span className="text-primary">{stats.last30d.revenue.toFixed(2)} €</span>
              </p>
              {stats.lastOrderAt && (
                <p className="text-[11px] text-muted-foreground">
                  Dernière commande : {new Date(stats.lastOrderAt).toLocaleDateString("fr-FR")}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Évolution (6 mois)
              </p>
              <div className="flex items-end gap-1.5 h-28 px-1">
                {stats.monthly.map((m) => (
                  <div key={m.month} className="flex-1 flex flex-col items-center gap-1">
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className="w-full rounded-t bg-gradient-to-t from-primary/40 to-primary"
                        style={{ height: `${(m.qty / maxQty) * 100}%`, minHeight: m.qty > 0 ? 4 : 2 }}
                        title={`${m.qty} ventes · ${m.revenue.toFixed(2)} €`}
                      />
                    </div>
                    <span className="text-[9px] text-muted-foreground truncate w-full text-center">{m.month}</span>
                  </div>
                ))}
              </div>
            </div>

            {stats.variants.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Par déclinaison
                </p>
                <div className="space-y-1.5">
                  {stats.variants.map((v) => (
                    <div key={v.label} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                      <span className="text-sm text-foreground truncate">{v.label}</span>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {v.qty} ventes · <span className="text-primary font-semibold">{v.revenue.toFixed(2)} €</span>
                      </span>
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

const StatCard = ({ icon, label, value, accent }: { icon: React.ReactNode; label: string; value: string; accent?: boolean }) => (
  <div className={`rounded-xl border p-3 space-y-1 ${accent ? "border-primary/40 bg-primary/5" : "border-border bg-secondary/30"}`}>
    <p className="text-[10px] uppercase tracking-wide text-muted-foreground flex items-center gap-1">{icon} {label}</p>
    <p className={`text-base font-bold ${accent ? "text-primary" : "text-foreground"}`}>{value}</p>
  </div>
);

export default ProductStatsDialog;
