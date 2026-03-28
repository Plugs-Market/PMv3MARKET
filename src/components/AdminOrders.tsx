import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { RefreshCw, Package, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";

interface OrderItem {
  id: string;
  product_name: string;
  variant_label: string | null;
  quantity: number;
  price: number;
}

interface Order {
  id: string;
  user_id: string;
  username: string;
  total: number;
  status: string;
  created_at: string;
  items: OrderItem[];
}

const AdminOrders = ({ isReadOnly = false }: { isReadOnly?: boolean }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-shop", {
        body: { action: "list_orders", session_token: token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setOrders(data.orders || []);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-primary font-medium">{orders.length} commande{orders.length > 1 ? "s" : ""}</p>
        <Button variant="ghost" size="icon" onClick={fetchOrders} className="shrink-0">
          <RefreshCw size={16} />
        </Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <Package size={40} className="text-muted-foreground" />
          <p className="text-muted-foreground text-sm">Aucune commande</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div key={order.id} className="rounded-xl bg-card card-neon-border overflow-hidden">
              <button
                onClick={() => setExpandedOrder(expandedOrder === order.id ? null : order.id)}
                className="w-full p-4 text-left"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-foreground">{order.username}</span>
                  <span className="text-sm font-bold text-primary">{Number(order.total).toFixed(2)} €</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    {new Date(order.created_at).toLocaleDateString("fr-FR", {
                      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
                    })}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-primary/20 text-primary text-xs font-bold uppercase">
                      {order.status}
                    </span>
                    {expandedOrder === order.id ? <ChevronUp size={14} className="text-muted-foreground" /> : <ChevronDown size={14} className="text-muted-foreground" />}
                  </div>
                </div>
              </button>

              {expandedOrder === order.id && (
                <div className="px-4 pb-4 border-t border-border pt-3 space-y-2">
                  <p className="text-xs text-muted-foreground mb-2">ID: {order.id.slice(0, 8)}...</p>
                  {order.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-secondary/50">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-foreground truncate">{item.product_name}</p>
                        {item.variant_label && (
                          <p className="text-xs text-muted-foreground">{item.variant_label}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0 ml-3">
                        <p className="text-sm font-medium text-foreground">×{item.quantity}</p>
                        <p className="text-xs text-primary">{(item.price * item.quantity).toFixed(2)} €</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminOrders;
