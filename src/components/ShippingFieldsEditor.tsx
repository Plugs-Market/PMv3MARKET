import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Truck, Pencil, X, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CopyButton } from "@/lib/ticketMessage";
import { toast } from "sonner";
import { invokeSupportTickets, uploadTicketImage as uploadTicketImageApi } from "@/lib/tickets/support-tickets-client";

export interface ShippingField {
  label: string;
  value: string;
  type?: "text" | "email" | "tel" | "number" | "textarea";
  placeholder?: string;
  required?: boolean;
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

  const validate = (): string | null => {
    for (const f of fields) {
      const v = (values[f.label] ?? "").trim();
      if (f.required && !v) return `Champ requis : ${f.label}`;
      if (!v) continue;
      if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `${f.label} : email invalide`;
      if (f.type === "tel" && !/^[+\d\s().-]{4,}$/.test(v)) return `${f.label} : téléphone invalide`;
      if (f.type === "number" && !/^-?\d+(\.\d+)?$/.test(v)) return `${f.label} : nombre invalide`;
    }
    return null;
  };

  const handleSave = async () => {
    const err = validate();
    if (err) { toast.error(err); return; }
    setSaving(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const payload = fields.map((f) => ({ label: f.label, value: values[f.label] ?? f.value }));
      const { data } = await invokeSupportTickets({
        body: { action: "update_shipping_fields", token, order_id: orderId, fields: payload },
      });
      if (data?.success) {
        toast.success("Infos mises à jour");
        // Preserve type metadata from the original list
        const metaByLabel: Record<string, ShippingField> = {};
        for (const f of fields) metaByLabel[f.label] = f;
        const merged: ShippingField[] = (data.shipping || []).map((s: any) => ({
          ...metaByLabel[s.label],
          ...s,
        }));
        onUpdated?.(merged);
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

  const renderInput = (f: ShippingField) => {
    const val = values[f.label] ?? "";
    const onChange = (v: string) => setValues((s) => ({ ...s, [f.label]: v }));
    if (f.type === "textarea") {
      return (
        <Textarea
          value={val}
          onChange={(e) => onChange(e.target.value)}
          placeholder={f.placeholder}
          className="text-xs min-h-[60px]"
          maxLength={500}
        />
      );
    }
    const htmlType = f.type === "email" ? "email" : f.type === "tel" ? "tel" : f.type === "number" ? "number" : "text";
    return (
      <Input
        type={htmlType}
        inputMode={f.type === "tel" ? "tel" : f.type === "number" ? "decimal" : f.type === "email" ? "email" : undefined}
        value={val}
        onChange={(e) => onChange(e.target.value)}
        placeholder={f.placeholder}
        className="h-8 text-xs"
        maxLength={500}
      />
    );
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
          {!showHeader && canEdit && (
            <div className="pt-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(true)} className="h-8 gap-1.5 w-full">
                <Pencil size={12} /> Modifier
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {fields.map((f, i) => (
            <div key={i} className="space-y-1">
              <label className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {f.label}{f.required ? " *" : ""}
              </label>
              {renderInput(f)}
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
