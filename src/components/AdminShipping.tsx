import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Edit2, Truck, GripVertical, FileText, Copy } from "lucide-react";
import { toast } from "sonner";
import { useDragReorder } from "@/hooks/useDragReorder";
import { shopInvoke } from "@/lib/shop/shop-admin-client";

interface FormField {
  id: string;
  label: string;
  placeholder: string;
  type: "text" | "email" | "tel" | "number" | "textarea";
  required: boolean;
}

interface ShippingMethod {
  id: string;
  title: string;
  description: string;
  price: number;
  delivery_time: string;
  is_active: boolean;
  sort_order: number;
  form_fields: FormField[];
}

const FIELD_TYPES = [
  { value: "text", label: "Texte" },
  { value: "email", label: "Email" },
  { value: "tel", label: "Téléphone" },
  { value: "number", label: "Nombre" },
  { value: "textarea", label: "Zone de texte" },
];

const generateId = () => Math.random().toString(36).substring(2, 10);

const AdminShipping = ({ }: {}) => {
  const [methods, setMethods] = useState<ShippingMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingMethod, setEditingMethod] = useState<ShippingMethod | null>(null);
  const [form, setForm] = useState({ title: "", description: "", price: 0, delivery_time: "" });
  const [formFields, setFormFields] = useState<FormField[]>([]);

  const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
      body: { action, session_token: token, ...extra },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return null;
    }
    return data;
  };

  const fetchMethods = async () => {
    setLoading(true);
    const data = await callAdmin("list_shipping");
    if (data?.shipping_methods) setMethods(data.shipping_methods);
    setLoading(false);
  };

  useEffect(() => { fetchMethods(); }, []);

  const handleSave = async () => {
    if (!form.title.trim()) { toast.error("Titre requis"); return; }
    const payload = { ...form, form_fields: formFields };
    if (editingMethod) {
      await callAdmin("update_shipping", { id: editingMethod.id, ...payload });
      toast.success("Méthode mise à jour");
    } else {
      await callAdmin("add_shipping", payload);
      toast.success("Méthode ajoutée");
    }
    setShowModal(false);
    setEditingMethod(null);
    fetchMethods();
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Supprimer cette méthode d'envoi ?")) return;
    await callAdmin("delete_shipping", { id });
    toast.success("Méthode supprimée");
    fetchMethods();
  };

  const handleDuplicate = async (method: ShippingMethod) => {
    const fields = Array.isArray(method.form_fields) ? method.form_fields : [];
    const res = await callAdmin("add_shipping", {
      title: `${method.title} (copie)`,
      description: method.description || "",
      price: method.price || 0,
      delivery_time: method.delivery_time || "",
      form_fields: fields.map((f) => ({ ...f, id: generateId() })),
    });
    if (res) {
      toast.success("Méthode dupliquée");
      fetchMethods();
    }
  };

  const handleToggle = async (method: ShippingMethod) => {
    await callAdmin("update_shipping", { id: method.id, is_active: !method.is_active });
    fetchMethods();
  };

  const openAdd = () => {
    setEditingMethod(null);
    setForm({ title: "", description: "", price: 0, delivery_time: "" });
    setFormFields([]);
    setShowModal(true);
  };

  const openEdit = (m: ShippingMethod) => {
    setEditingMethod(m);
    setForm({ title: m.title, description: m.description, price: m.price, delivery_time: m.delivery_time });
    setFormFields(Array.isArray(m.form_fields) ? m.form_fields : []);
    setShowModal(true);
  };

  const addField = () => {
    setFormFields(f => [...f, { id: generateId(), label: "", placeholder: "", type: "text", required: true }]);
  };

  const updateField = (id: string, updates: Partial<FormField>) => {
    setFormFields(f => f.map(ff => ff.id === id ? { ...ff, ...updates } : ff));
  };

  const removeField = (id: string) => {
    setFormFields(f => f.filter(ff => ff.id !== id));
  };

  const drag = useDragReorder(methods, async (reordered) => {
    setMethods(reordered);
    await callAdmin("reorder_shipping", { shipping_ids: reordered.map(m => m.id) });
    toast.success("Ordre mis à jour");
  });

  if (loading) return <p className="text-muted-foreground text-center py-12">Chargement...</p>;

  return (
    <div className="space-y-4">
      
        <Button className="w-full gap-2" onClick={openAdd}>
          <Plus size={16} /> Ajouter une méthode d'envoi
        </Button>
      

      <Dialog open={showModal} onOpenChange={(open) => { if (!open) { setShowModal(false); setEditingMethod(null); } }}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingMethod ? "Modifier la méthode" : "Nouvelle méthode d'envoi"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Titre</label>
              <Input value={form.title} onChange={(e) => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Ex: Lettre suivie, Colissimo..." />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Description</label>
              <Textarea value={form.description} onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Détails de la méthode d'envoi..." rows={3} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Prix (€)</label>
                <Input type="number" step="0.01" min="0" value={form.price} onChange={(e) => setForm(f => ({ ...f, price: parseFloat(e.target.value) || 0 }))} placeholder="0.00" />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Délai de livraison</label>
                <Input value={form.delivery_time} onChange={(e) => setForm(f => ({ ...f, delivery_time: e.target.value }))} placeholder="Ex: 2-3 jours" />
              </div>
            </div>

            {/* Form Fields Configuration */}
            <div className="border-t border-border pt-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <FileText size={14} className="text-primary" />
                  <span className="text-xs font-semibold text-foreground">Formulaire client</span>
                </div>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={addField}>
                  <Plus size={12} /> Champ
                </Button>
              </div>
              {formFields.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-3">Aucun champ — ajoutez des champs pour le formulaire de livraison</p>
              ) : (
                <div className="space-y-3">
                  {formFields.map((field) => (
                    <div key={field.id} className="p-3 rounded-lg bg-secondary/50 border border-border space-y-2">
                      <div className="flex items-center gap-2">
                        <Input
                          value={field.label}
                          onChange={(e) => updateField(field.id, { label: e.target.value })}
                          placeholder="Titre du champ"
                          className="flex-1 h-8 text-xs"
                        />
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive shrink-0" onClick={() => removeField(field.id)}>
                          <Trash2 size={12} />
                        </Button>
                      </div>
                      <Input
                        value={field.placeholder}
                        onChange={(e) => updateField(field.id, { placeholder: e.target.value })}
                        placeholder="Placeholder (texte indicatif)"
                        className="h-8 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <Select value={field.type} onValueChange={(val) => updateField(field.id, { type: val as FormField["type"] })}>
                          <SelectTrigger className="h-8 text-xs flex-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {FIELD_TYPES.map(ft => (
                              <SelectItem key={ft.value} value={ft.value}>{ft.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Switch
                            checked={field.required}
                            onCheckedChange={(val) => updateField(field.id, { required: val })}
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
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowModal(false); setEditingMethod(null); }}>Annuler</Button>
            <Button disabled={!form.title.trim()} onClick={handleSave}>
              {editingMethod ? "Enregistrer" : "Créer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {methods.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Truck className="mx-auto mb-3 opacity-40" size={40} />
          <p className="text-sm">Aucune méthode d'envoi configurée</p>
        </div>
      ) : (
        <div className="space-y-2" ref={drag.listRef}>
          {methods.map((method, idx) => (
            <div
              key={method.id}
              data-drag-item
              draggable={!false}
              onDragStart={() => drag.onDragStart(idx)}
              onDragOver={(e) => drag.onDragOver(e, idx)}
              onDrop={() => drag.onDrop(idx)}
              onDragEnd={drag.onDragEnd}
              onTouchStart={(e) => !false && drag.onTouchStart(e, idx)}
              onTouchMove={drag.onTouchMove}
              onTouchEnd={drag.onTouchEnd}
              className={`rounded-xl bg-card card-neon-border p-4 transition-all ${
                drag.dragIndex === idx ? "opacity-50 scale-95" : ""
              } ${drag.overIndex === idx && drag.dragIndex !== idx ? "ring-2 ring-primary" : ""} ${
                !method.is_active ? "opacity-60" : ""
              }`}
            >
              <div className="flex items-start gap-3">
                
                  <div className="shrink-0 cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground mt-1">
                    <GripVertical size={16} />
                  </div>
                
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <Truck size={14} className="text-primary shrink-0" />
                    <span className="font-semibold text-foreground text-sm truncate">{method.title}</span>
                    {!method.is_active && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-muted text-muted-foreground">Désactivé</span>
                    )}
                  </div>
                  {method.description && (
                    <p className="text-xs text-muted-foreground mb-1 line-clamp-2">{method.description}</p>
                  )}
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{method.price.toFixed(2)} €</span>
                    {method.delivery_time && <span>• {method.delivery_time}</span>}
                    {Array.isArray(method.form_fields) && method.form_fields.length > 0 && (
                      <span className="flex items-center gap-1">
                        <FileText size={10} /> {method.form_fields.length} champ{method.form_fields.length > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>
                </div>
                                  <div className="flex items-center gap-1 shrink-0">
                    <Switch
                      checked={method.is_active}
                      onCheckedChange={() => handleToggle(method)}
                      className="scale-75"
                    />
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(method)}>
                      <Edit2 size={12} />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleDuplicate(method)} title="Dupliquer">
                      <Copy size={12} />
                    </Button>

                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDelete(method.id)}>
                      <Trash2 size={12} />
                    </Button>
                  </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminShipping;
