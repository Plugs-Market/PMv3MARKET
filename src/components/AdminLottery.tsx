import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Ticket, Loader2, Plus, Search, Trash2, Power, PowerOff, Copy, Trophy, Users, Dices, X,
  Upload, Image as ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { lotteryAction } from "@/lib/lottery/lottery.functions";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import { shopInvoke } from "@/lib/shop/shop-admin-client";
import { compressImage } from "@/lib/imageCompression";


type Prize = {
  id?: string;
  product_id: string;
  variant_id: string | null;
  product: { id: string; name: string | null; price: number; image_url: string | null } | null;
  variant: { id: string; label: string; price: number; promo_price: number | null } | null;
};

type Winner = {
  id: string;
  username: string;
  tickets_held: number;
  prize: Prize | null;
};

type Giveaway = {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  starts_at: string;
  ends_at: string;
  ticket_cost_points: number;
  is_active: boolean;
  status: string;
  drawn_at: string | null;
  prizes: Prize[];
  total_tickets: number;
  participants: number;
  leaderboard: { user_id: string; username: string; tickets: number }[];
  winners: Winner[];
};

type ProductSearchResult = {
  id: string;
  name: string;
  image_url: string | null;
  price: number;
  variants: { id: string; label: string; price: number; promo_price: number | null }[];
};

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

const AdminLottery = ({ onBack }: { onBack: () => void }) => {
  const [items, setItems] = useState<Giveaway[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Giveaway | null>(null);
  const [detail, setDetail] = useState<Giveaway | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const call = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const data: any = await lotteryAction({ data: { action, session_token: token, ...extra } });
    if (!data?.success) throw new Error(data?.error || "Erreur");
    return data;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const d = await call("admin_list");
      setItems(d.giveaways || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [call]);

  useEffect(() => { refresh(); }, [refresh]);

  const act = async (id: string, action: string, extra: Record<string, unknown> = {}, okMsg?: string) => {
    setBusy(id);
    try {
      await call(action, { id, ...extra });
      if (okMsg) toast.success(okMsg);
      await refresh();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Ticket className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text flex-1">Loteries</h2>
          <Button onClick={() => { setEditing(null); setShowForm(true); }} size="icon" title="Créer un concours" className="h-9 w-9">
            <Plus size={16} />
          </Button>
        </div>
      }
    >
      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-center py-12">Aucun concours créé.</p>
      ) : (
        <div className="space-y-3">
          {items.map((g) => {
            const ended = new Date(g.ends_at).getTime() <= Date.now();
            return (
              <div key={g.id} className={`p-3 rounded-xl bg-card card-neon-border ${!g.is_active ? "opacity-60" : ""}`}>
                <div className="flex items-start gap-3">
                  {g.image_url ? (
                    <img src={g.image_url} alt="" className="w-14 h-14 rounded-lg object-cover" />
                  ) : (
                    <div className="w-14 h-14 rounded-lg bg-muted flex items-center justify-center"><Ticket size={18} className="text-muted-foreground" /></div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground truncate">{g.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDate(g.starts_at)} → {fmtDate(g.ends_at)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {g.prizes.length} lot(s) · {g.ticket_cost_points} pt / ticket
                    </p>
                    <p className="text-sm text-primary font-bold">
                      {g.total_tickets.toLocaleString("fr-FR")} tickets · {g.participants} participant(s)
                    </p>
                    <p className="text-[11px] mt-0.5">
                      {g.status === "drawn" ? (
                        <span className="text-green-400">Tirage effectué {g.drawn_at ? `le ${fmtDate(g.drawn_at)}` : ""}</span>
                      ) : ended ? (
                        <span className="text-amber-400">Terminé — tirage en attente</span>
                      ) : (
                        <span className="text-muted-foreground">En cours</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <Button size="sm" variant="outline" className="h-8" onClick={() => { setEditing(g); setShowForm(true); }}>Modifier</Button>
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setDetail(g)}>
                    <Users size={14} className="mr-1" /> Détails
                  </Button>
                  {g.status !== "drawn" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={busy === g.id || g.prizes.length === 0}
                      onClick={() => {
                        if (!confirm("Lancer le tirage au sort maintenant ? Cette action est définitive.")) return;
                        act(g.id, "admin_draw", {}, "Tirage effectué");
                      }}
                    >
                      {busy === g.id ? <Loader2 size={14} className="animate-spin" /> : <><Dices size={14} className="mr-1" /> Tirer</>}
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" className="h-8 w-8" title="Dupliquer" onClick={() => act(g.id, "admin_duplicate", {}, "Concours dupliqué")}>
                    <Copy size={14} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    title={g.is_active ? "Désactiver" : "Activer"}
                    onClick={() => act(g.id, "admin_upsert", {
                      title: g.title,
                      description: g.description,
                      image_url: g.image_url,
                      starts_at: g.starts_at,
                      ends_at: g.ends_at,
                      ticket_cost_points: g.ticket_cost_points,
                      is_active: !g.is_active,
                    })}
                  >
                    {g.is_active ? <Power size={14} className="text-green-400" /> : <PowerOff size={14} className="text-muted-foreground" />}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    title="Supprimer"
                    onClick={() => { if (confirm("Supprimer ce concours ?")) act(g.id, "admin_delete", {}, "Concours supprimé"); }}
                  >
                    <Trash2 size={14} className="text-destructive" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <GiveawayFormDialog
        open={showForm}
        onOpenChange={setShowForm}
        editing={editing}
        call={call}
        onSaved={() => { setShowForm(false); refresh(); }}
      />

      <Dialog open={!!detail} onOpenChange={(v) => { if (!v) setDetail(null); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Trophy size={18} className="text-primary" />{detail?.title}</DialogTitle>
            <DialogDescription>Participants, classement et gagnants du concours.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">Lots</Label>
              <div className="space-y-1 mt-1">
                {(detail?.prizes || []).map((p, i) => (
                  <p key={p.id || i} className="text-sm">
                    {i + 1}. {p.product?.name || "—"}{p.variant ? ` — ${p.variant.label}` : ""}
                  </p>
                ))}
              </div>
            </div>
            {(detail?.winners?.length || 0) > 0 && (
              <div>
                <Label className="text-xs uppercase tracking-wide text-muted-foreground">Gagnants</Label>
                <div className="space-y-1 mt-1">
                  {detail!.winners.map((w) => (
                    <p key={w.id} className="text-sm">
                      🏆 <span className="font-semibold">{w.username}</span> — {w.prize?.product?.name || "Lot"}
                      {w.prize?.variant ? ` (${w.prize.variant.label})` : ""}
                    </p>
                  ))}
                </div>
              </div>
            )}
            <div>
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                Classement ({detail?.participants || 0} participants · {detail?.total_tickets || 0} tickets)
              </Label>
              <div className="space-y-1 mt-1">
                {(detail?.leaderboard || []).map((l, i) => (
                  <p key={l.user_id} className="text-sm flex justify-between">
                    <span>{i + 1}. {l.username}</span>
                    <span className="text-primary font-semibold">{l.tickets.toLocaleString("fr-FR")}</span>
                  </p>
                ))}
                {(detail?.leaderboard || []).length === 0 && (
                  <p className="text-sm text-muted-foreground">Aucune participation pour le moment.</p>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </AdminFixedPage>
  );
};

const GiveawayFormDialog = ({
  open,
  onOpenChange,
  editing,
  call,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: Giveaway | null;
  call: (action: string, extra?: Record<string, unknown>) => Promise<any>;
  onSaved: () => void;
}) => {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [cost, setCost] = useState("1");
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadImage = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) { toast.error("Image trop lourde (max 10 Mo)"); return; }
    setUploading(true);
    try {
      let toUpload: File = file;
      try { toUpload = await compressImage(file, { maxDim: 1600, quality: 0.85 }); } catch { /* garde l'original */ }
      const token = localStorage.getItem("plugs_market_token");
      const { data: signed } = await shopInvoke({
        body: { action: "create_product_image_upload_url", session_token: token, file_name: toUpload.name },
      });
      if (!signed?.success || !signed?.signedUrl) {
        toast.error(signed?.error || "Impossible de préparer l'upload");
        return;
      }
      const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
      const uploadUrl = String(signed.signedUrl).startsWith("http")
        ? String(signed.signedUrl)
        : `${supabaseUrl}/storage/v1${signed.signedUrl}`;
      const res = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": toUpload.type || "image/jpeg", "x-upsert": "false" },
        body: toUpload,
      });
      if (!res.ok) { toast.error(`Erreur upload (${res.status})`); return; }
      setImageUrl(String(signed.public_url || ""));
      toast.success("Image ajoutée");
    } catch {
      toast.error("Erreur réseau pendant l'upload");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) uploadImage(f);
  };

  const handleLibrarySelect = (items: MediaLibraryItem[]) => {
    const img = items.find((i) => i.type === "image");
    if (img) { setImageUrl(img.url); toast.success("Image sélectionnée"); }
  };



  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProductSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<ProductSearchResult | null>(null);
  const [variantId, setVariantId] = useState("__none__");

  useEffect(() => {
    if (!open) return;
    setQuery(""); setResults([]); setPicked(null); setVariantId("__none__");
    if (editing) {
      setTitle(editing.title);
      setDescription(editing.description || "");
      setImageUrl(editing.image_url || "");
      setStartsAt(toLocalInput(editing.starts_at));
      setEndsAt(toLocalInput(editing.ends_at));
      setCost(String(editing.ticket_cost_points));
      setPrizes(editing.prizes || []);
    } else {
      const now = new Date();
      const week = new Date(now.getTime() + 7 * 86400000);
      setTitle(""); setDescription(""); setImageUrl("");
      setStartsAt(toLocalInput(now.toISOString()));
      setEndsAt(toLocalInput(week.toISOString()));
      setCost("1");
      setPrizes([]);
    }
  }, [open, editing]);

  const doSearch = async () => {
    setSearching(true);
    try {
      const d = await call("admin_search_products", { query });
      setResults(d.products || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSearching(false);
    }
  };

  const addPrize = () => {
    if (!picked) return;
    const v = variantId === "__none__" ? null : picked.variants.find((x) => x.id === variantId) || null;
    setPrizes((prev) => [
      ...prev,
      {
        product_id: picked.id,
        variant_id: v?.id ?? null,
        product: { id: picked.id, name: picked.name, price: picked.price, image_url: picked.image_url },
        variant: v,
      },
    ]);
    setPicked(null);
    setVariantId("__none__");
    setResults([]);
    setQuery("");
  };

  const save = async () => {
    if (!title.trim()) { toast.error("Titre requis"); return; }
    if (!endsAt) { toast.error("Date de fin requise"); return; }
    setSaving(true);
    try {
      await call("admin_upsert", {
        id: editing?.id || null,
        title: title.trim(),
        description: description.trim() || null,
        image_url: imageUrl.trim() || null,
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
        ticket_cost_points: Number(cost) || 1,
        is_active: editing?.is_active ?? true,
        prizes: prizes.map((p) => ({ product_id: p.product_id, variant_id: p.variant_id })),
      });
      toast.success(editing ? "Concours mis à jour" : "Concours créé");
      onSaved();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] sm:w-full max-w-lg max-h-[88vh] overflow-y-auto p-4 sm:p-6 rounded-2xl">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg"><Ticket size={18} className="text-primary shrink-0" />{editing ? "Modifier le concours" : "Créer un concours"}</DialogTitle>
          <DialogDescription className="text-left text-xs sm:text-sm">Chaque lot ajouté correspond à un gagnant tiré au sort à la fin du concours.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Titre</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Giveaway de la semaine" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Description</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Règles, précisions…" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Image du concours (optionnel)</Label>
            {imageUrl && (
              <div className="relative rounded-lg overflow-hidden border border-border/50">
                <img src={imageUrl} alt="Visuel du concours" className="w-full max-h-40 object-cover" />
                <button
                  type="button"
                  onClick={() => setImageUrl("")}
                  className="absolute top-1 right-1 bg-background/80 hover:bg-destructive hover:text-destructive-foreground rounded-full p-1"
                  aria-label="Retirer l'image"
                ><X size={14} /></button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 size={14} className="mr-1 animate-spin" /> : <Upload size={14} className="mr-1" />}
                Appareil
              </Button>
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setPickerOpen(true)} disabled={uploading}>
                <ImageIcon size={14} className="mr-1" />Galerie
              </Button>
            </div>
            <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={handleFile} />
            <Input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="ou collez une URL https://…" className="text-xs" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">Début</Label>
              <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="w-full min-w-0 text-sm" />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">Fin</Label>
              <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="w-full min-w-0 text-sm" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Points par ticket</Label>
            <Input type="number" min={1} value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>


          <div className="space-y-2 pt-1">
            <Label className="text-xs uppercase tracking-wide text-muted-foreground">Lots à gagner ({prizes.length})</Label>
            {prizes.length > 0 && (
              <div className="space-y-1">
                {prizes.map((p, i) => (
                  <div key={i} className="flex items-center gap-2 p-2 rounded-lg border border-border/40">
                    {p.product?.image_url ? (
                      <img src={p.product.image_url} alt="" className="w-9 h-9 rounded-md object-cover" />
                    ) : <div className="w-9 h-9 rounded-md bg-muted" />}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">{p.product?.name || "—"}</p>
                      {p.variant && <p className="text-[11px] text-muted-foreground truncate">{p.variant.label}</p>}
                    </div>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setPrizes((prev) => prev.filter((_, j) => j !== i))}>
                      <X size={14} className="text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un produit" onKeyDown={(e) => { if (e.key === "Enter") doSearch(); }} />
              <Button onClick={doSearch} variant="outline" size="icon" disabled={searching}>
                {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
              </Button>
            </div>

            {results.length > 0 && !picked && (
              <div className="max-h-52 overflow-y-auto space-y-1 border border-border/40 rounded-lg p-2">
                {results.map((p) => (
                  <button key={p.id} onClick={() => { setPicked(p); setVariantId("__none__"); }} className="w-full flex items-center gap-2 p-2 rounded-md hover:bg-primary/10 text-left">
                    {p.image_url ? <img src={p.image_url} alt="" className="w-9 h-9 rounded-sm object-cover" /> : <div className="w-9 h-9 rounded-sm bg-muted" />}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">{p.name}</p>
                      <p className="text-[11px] text-muted-foreground">{p.price.toFixed(2)} € · {p.variants.length} variante(s)</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {picked && (
              <div className="p-2 rounded-lg border border-primary/30 bg-primary/5 space-y-2">
                <p className="text-sm font-semibold truncate">{picked.name}</p>
                {picked.variants.length > 0 && (
                  <Select value={variantId} onValueChange={setVariantId}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Produit complet (sans déclinaison)</SelectItem>
                      {picked.variants.map((v) => (
                        <SelectItem key={v.id} value={v.id}>{v.label} — {(v.promo_price ?? v.price).toFixed(2)} €</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1 h-9" onClick={() => setPicked(null)}>Annuler</Button>
                  <Button className="flex-1 h-9" onClick={addPrize}>Ajouter ce lot</Button>
                </div>
              </div>
            )}
          </div>

          <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-3 pb-1 bg-background/95 backdrop-blur border-t border-border/40 flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
            <Button className="flex-1" onClick={save} disabled={saving || uploading}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : "Enregistrer"}
            </Button>
          </div>
        </div>

        <MediaLibraryPicker
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          accept="image"
          multiple={false}
          max={1}
          onSelect={handleLibrarySelect}
        />
      </DialogContent>
    </Dialog>

    </Dialog>
  );
};

export default AdminLottery;
