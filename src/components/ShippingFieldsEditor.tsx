import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Truck, Pencil, X, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CopyButton } from "@/lib/ticketMessage";
import { toast } from "sonner";

export interface ShippingField {
  label: string;
  value: string;
}

interface Props {
  orderId: string;
  fields: ShippingField[];
  canEdit?: boolean;
  onUpdated?: (fields: ShippingField[]) => void;
  /** show truck title header */
  showHeader?: boolean;
}

const ShippingFieldsEditor = ({ orderId, fields, canEdit = true, onUpdated, showHeader = true }: Props) => {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const map: Record<string, string> = {};
    for (const f of fields) map[f.label] = f.value;
    setValues(map);
  }, [fields]);

  if (!fields || fields.length === 0) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const payload = fields.map((f) => ({ label: f.label, value: values[f.label] ?? f.value }));
      const { data } = await supabase.functions.invoke("support-tickets", {
        body: { action: "update_shipping_fields", token, order_id: orderId, fields: payload },
      });
      if (data?.success) {
        toast.success("Infos mises à jour");
        onUpdated?.(data.shipping || []);
        setEditing(false);
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-1">
      {showHeader && (
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-1.5">
            <Truck size={13} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">Livraison</span>
          </div>
          {canEdit && !editing && (
            <button
              onClick={() => setEditing(true)}
              className="text-[10px] text-primary inline-flex items-center gap-1 hover:underline"
            >
              <Pencil size={11} /> Modifier
            </button>
          )}
        </div>
      )}

      {!editing ? (
        <div className="space-y-1">
          {fields.map((f, i) => (
            <div key={i} className="flex items-start gap-2 text-xs">
              <span className="text-muted-foreground shrink-0">{f.label} :</span>
              <span className="text-foreground break-all flex-1">{f.value}</span>
              <CopyButton value={f.value} />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {fields.map((f, i) => (
            <div key={i} className="space-y-1">
              <label className="text-[10px] uppercase tracking-wide text-muted-foreground">{f.label}</label>
              <Input
                value={values[f.label] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.label]: e.target.value }))}
                className="h-8 text-xs"
                maxLength={500}
              />
            </div>
          ))}
          <div className="flex items-center gap-2 pt-1">
            <Button size="sm" onClick={handleSave} disabled={saving} className="h-8 gap-1.5 flex-1">
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
              Enregistrer
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const map: Record<string, string> = {};
                for (const f of fields) map[f.label] = f.value;
                setValues(map);
                setEditing(false);
              }}
              disabled={saving}
              className="h-8 gap-1.5"
            >
              <X size={12} /> Annuler
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ShippingFieldsEditor;
