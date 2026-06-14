import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, FileText, Loader2, Save, ArrowUp, ArrowDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface FormField {
  id: string;
  label: string;
  placeholder: string;
  type: "text" | "email" | "tel" | "number" | "textarea";
  required: boolean;
}

const FIELD_TYPES = [
  { value: "text", label: "Texte" },
  { value: "email", label: "Email" },
  { value: "tel", label: "Téléphone" },
  { value: "number", label: "Nombre" },
  { value: "textarea", label: "Zone de texte" },
] as const;

const genId = () => Math.random().toString(36).substring(2, 10);

interface Props {
  open: boolean;
  productType: "MEET-UP" | "LIVRAISON";
  onClose: () => void;
}

const AdminMeetupOrderFormDialog = ({ open, productType, onClose }: Props) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [fields, setFields] = useState<FormField[]>([]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    supabase.functions
      .invoke("admin-telegram", { body: { action: "list_meetup_order_forms", session_token: token } })
      .then(({ data }) => {
        const found = (data?.forms || []).find((f: any) => f.product_type === productType);
        if (found) {
          setTitle(found.title || "");
          setIsActive(found.is_active !== false);
          setFields(Array.isArray(found.form_fields) ? found.form_fields : []);
        } else {
          setTitle("");
          setIsActive(true);
          setFields([]);
        }
      })
      .finally(() => setLoading(false));
  }, [open, productType]);

  const addField = () =>
    setFields((f) => [...f, { id: genId(), label: "", placeholder: "", type: "text", required: true }]);

  const updateField = (id: string, patch: Partial<FormField>) =>
    setFields((f) => f.map((ff) => (ff.id === id ? { ...ff, ...patch } : ff)));

  const removeField = (id: string) => setFields((f) => f.filter((ff) => ff.id !== id));

  const moveField = (index: number, dir: -1 | 1) =>
    setFields((f) => {
      const next = [...f];
      const target = index + dir;
      if (target < 0 || target >= next.length) return f;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const save = async () => {
    setSaving(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-telegram", {
      body: {
        action: "upsert_meetup_order_form",
        session_token: token,
        product_type: productType,
        title,
        is_active: isActive,
        form_fields: fields,
      },
    });
    setSaving(false);
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return;
    }
    toast.success("Formulaire enregistré");
    onClose();
  };

  const removeForm = async () => {
    if (!confirm("Supprimer ce formulaire ?")) return;
    setSaving(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-telegram", {
      body: { action: "delete_meetup_order_form", session_token: token, product_type: productType },
    });
    setSaving(false);
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return;
    }
    toast.success("Formulaire supprimé");
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Formulaire {productType}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="py-10 flex justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs">Titre affiché au client</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`Ex: Informations ${productType}`}
                className="mt-1"
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={isActive} onCheckedChange={setIsActive} />
              <Label className="text-xs">Formulaire actif</Label>
            </div>

            <div className="border-t border-border pt-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <FileText size={14} className="text-primary" />
                  <span className="text-xs font-semibold">Champs du formulaire</span>
                </div>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={addField}>
                  <Plus size={12} /> Champ
                </Button>
              </div>

              {fields.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-3">
                  Aucun champ — ajoutez des champs pour demander des infos au client.
                </p>
              ) : (
                <div className="space-y-3">
                  {fields.map((f, idx) => (
                    <div key={f.id} className="p-3 rounded-lg bg-secondary/50 border border-border space-y-2">
                      <div className="flex items-center gap-1">
                        <div className="flex flex-col gap-0.5 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-5 w-6"
                            disabled={idx === 0}
                            onClick={() => moveField(idx, -1)}
                          >
                            <ArrowUp size={12} />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-5 w-6"
                            disabled={idx === fields.length - 1}
                            onClick={() => moveField(idx, 1)}
                          >
                            <ArrowDown size={12} />
                          </Button>
                        </div>
                        <Input
                          value={f.label}
                          onChange={(e) => updateField(f.id, { label: e.target.value })}
                          placeholder="Titre du champ"
                          className="flex-1 h-8 text-xs"
                        />
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive shrink-0" onClick={() => removeField(f.id)}>
                          <Trash2 size={12} />
                        </Button>
                      </div>
                      <Input
                        value={f.placeholder}
                        onChange={(e) => updateField(f.id, { placeholder: e.target.value })}
                        placeholder="Placeholder"
                        className="h-8 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <Select value={f.type} onValueChange={(v) => updateField(f.id, { type: v as FormField["type"] })}>
                          <SelectTrigger className="h-8 text-xs flex-1"><SelectValue /></SelectTrigger>
                          <SelectContent position="popper" sideOffset={4} className="z-[1400]">
                            {FIELD_TYPES.map((t) => (
                              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Switch
                            checked={f.required}
                            onCheckedChange={(v) => updateField(f.id, { required: v })}
                            className="scale-75"
                          />
                          <span className="text-[10px] text-muted-foreground">Requis</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-2 flex-col-reverse sm:flex-row">
          <Button variant="ghost" className="text-destructive" onClick={removeForm} disabled={saving || loading}>
            Supprimer
          </Button>
          <Button variant="outline" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button onClick={save} disabled={saving || loading} className="gap-1">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AdminMeetupOrderFormDialog;
