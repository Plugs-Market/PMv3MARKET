import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Truck } from "lucide-react";
import ShippingFieldsEditor, { ShippingField } from "@/components/ShippingFieldsEditor";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  orderId: string;
  orderStatus: string;
  isAdmin?: boolean;
}

const ShippingInfoDialog = ({ open, onOpenChange, orderId, orderStatus, isAdmin = false }: Props) => {
  const [loading, setLoading] = useState(true);
  const [shipping, setShipping] = useState<ShippingField[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    const token = localStorage.getItem("plugs_market_token");
    supabase.functions
      .invoke("support-tickets", {
        body: { action: "get_order_details", token, order_id: orderId },
      })
      .then(({ data }) => {
        if (data?.success) {
          setShipping(data.order?.shipping || []);
        } else {
          setError(data?.error || "Erreur");
        }
      })
      .catch(() => setError("Erreur de connexion"))
      .finally(() => setLoading(false));
  }, [open, orderId]);

  const canEdit = isAdmin || (orderStatus !== "livree" && orderStatus !== "annulee");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Truck size={16} className="text-primary" />
            Infos de livraison
          </DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="py-8 flex items-center justify-center">
            <Loader2 className="animate-spin text-muted-foreground" size={20} />
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : shipping.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">
            Aucune info de livraison sur cette commande.
          </p>
        ) : (
          <ShippingFieldsEditor
            orderId={orderId}
            fields={shipping}
            canEdit={canEdit}
            onUpdated={setShipping}
            showHeader={false}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ShippingInfoDialog;
