import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Search, Save, RefreshCw, EyeOff, ShieldAlert, Globe2, Bot, Share2,
  FileCode2, Image as ImageIcon, CheckCircle2, AlertTriangle, XCircle, Eye,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import { adminWebsiteInvoke } from "@/lib/website/website-admin-client";

interface SeoState {
  site_title: string;
  title_template: string;
  description: string;
  author: string;
  og_image: string;
  og_type: string;
  twitter_site: string;
  canonical_base: string;
  index_enabled: boolean;
  follow_enabled: boolean;
  noarchive: boolean;
  noimageindex: boolean;
  max_image_preview: string;
  max_snippet: number;
  verif_google: string;
  verif_bing: string;
  verif_yandex: string;
  verif_pinterest: string;
  jsonld_enabled: boolean;
  organization_name: string;
  organization_logo: string;
  sitemap_enabled: boolean;
  sitemap_include_blog: boolean;
  sitemap_include_pages: boolean;
  sitemap_include_products: boolean;
  robots_extra: string;
  stealth_mode: boolean;
  block_ai_bots: boolean;
  block_social_bots: boolean;
  stealth_exceptions: string[];
}

const EMPTY: SeoState = {
  site_title: "", title_template: "%page% — %site%", description: "", author: "",
  og_image: "", og_type: "website", twitter_site: "", canonical_base: "",
  index_enabled: true, follow_enabled: true, noarchive: true, noimageindex: true,
  max_image_preview: "large", max_snippet: -1,
  verif_google: "", verif_bing: "", verif_yandex: "", verif_pinterest: "",
  jsonld_enabled: true, organization_name: "", organization_logo: "",
  sitemap_enabled: true, sitemap_include_blog: true, sitemap_include_pages: true,
  sitemap_include_products: false, robots_extra: "",
  stealth_mode: false, block_ai_bots: false, block_social_bots: false, stealth_exceptions: [],
};

const Section = ({ icon: Icon, title, children }: { icon: any; title: string; children: React.ReactNode }) => (
  <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
      <Icon size={16} className="text-primary" />
      {title}
    </h3>
    {children}
  </div>
);

const Toggle = ({
  label, description, checked, onChange, danger,
}: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void; danger?: boolean }) => (
  <div className="flex items-start justify-between gap-3">
    <div className="min-w-0">
      <p className={`text-sm font-medium ${danger ? "text-destructive" : "text-foreground"}`}>{label}</p>
      {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
    </div>
    <Switch checked={checked} onCheckedChange={onChange} className="shrink-0 mt-0.5" />
  </div>
);

const AdminSeo = ({ onBack }: { onBack: () => void }) => {
  const [state, setState] = useState<SeoState>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState<null | "og" | "logo">(null);
  const [preview, setPreview] = useState<{ robots: string; head: any } | null>(null);

  const sessionToken = typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") : null;

  const set = <K extends keyof SeoState>(key: K, value: SeoState[K]) =>
    setState((prev) => ({ ...prev, [key]: value }));

  const load = async () => {
    setLoading(true);
    const { data } = await adminWebsiteInvoke({ body: { action: "get_seo_settings", session_token: sessionToken } });
    if (data?.success && data.settings) setState({ ...EMPTY, ...data.settings });
    else toast.error(data?.error || "Erreur de chargement");
    setLoading(false);
  };

  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const save = async () => {
    setSaving(true);
    const { data } = await adminWebsiteInvoke({
      body: { action: "update_seo_settings", session_token: sessionToken, settings: state },
    });
    setSaving(false);
    if (data?.success) {
      if (data.settings) setState({ ...EMPTY, ...data.settings });
      toast.success("Configuration SEO enregistrée");
    } else {
      toast.error(data?.error || "Erreur d'enregistrement");
    }
  };

  const openPreview = async () => {
    const { data } = await adminWebsiteInvoke({
      body: { action: "preview_seo", session_token: sessionToken, origin: window.location.origin },
    });
    if (data?.success) setPreview({ robots: data.robots_txt, head: data.head });
    else toast.error(data?.error || "Aperçu indisponible");
  };

  const audit = useMemo(() => {
    const rows: { label: string; level: "ok" | "warn" | "bad"; detail: string }[] = [];
    const t = state.site_title.trim().length;
    rows.push({
      label: "Titre",
      level: t === 0 ? "bad" : t < 20 || t > 60 ? "warn" : "ok",
      detail: `${t} caractères (idéal 20–60)`,
    });
    const d = state.description.trim().length;
    rows.push({
      label: "Description",
      level: d === 0 ? "bad" : d < 70 || d > 160 ? "warn" : "ok",
      detail: `${d} caractères (idéal 70–160)`,
    });
    rows.push({
      label: "Image de partage",
      level: state.og_image ? "ok" : "warn",
      detail: state.og_image ? "définie" : "aucune image og:image",
    });
    rows.push({
      label: "URL canonique",
      level: state.canonical_base.startsWith("https://") ? "ok" : "warn",
      detail: state.canonical_base || "non définie",
    });
    rows.push({
      label: "Sitemap",
      level: state.stealth_mode ? "warn" : state.sitemap_enabled ? "ok" : "warn",
      detail: state.stealth_mode ? "désactivé (mode discret)" : state.sitemap_enabled ? "/sitemap.xml actif" : "désactivé",
    });
    rows.push({
      label: "Indexation",
      level: state.stealth_mode ? "bad" : state.index_enabled ? "ok" : "warn",
      detail: state.stealth_mode ? "site invisible sur les moteurs" : state.index_enabled ? "autorisée" : "noindex actif",
    });
    return rows;
  }, [state]);

  const handlePick = (items: MediaLibraryItem[]) => {
    const url = items[0]?.url;
    if (url) set(pickerOpen === "logo" ? "organization_logo" : "og_image", url);
    setPickerOpen(null);
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Search className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">SEO & Visibilité</h2>
        <Button variant="ghost" size="icon" onClick={() => void load()} className="ml-auto shrink-0">
          <RefreshCw size={18} />
        </Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : (
        <div className="space-y-5">
          {state.stealth_mode && (
            <div className="p-3 rounded-xl border border-destructive/50 bg-destructive/10 flex items-start gap-3">
              <ShieldAlert size={18} className="text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-destructive">
                Mode discret actif : le site est masqué des moteurs de recherche (noindex + robots.txt bloquant + sitemap vide).
              </p>
            </div>
          )}

          {/* Identité */}
          <Section icon={Globe2} title="Identité du site">
            <div className="space-y-2">
              <Label className="text-xs">Titre du site</Label>
              <Input value={state.site_title} onChange={(e) => set("site_title", e.target.value)} placeholder="Ma boutique" />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Gabarit de titre des pages</Label>
              <Input value={state.title_template} onChange={(e) => set("title_template", e.target.value)} placeholder="%page% — %site%" />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Meta description</Label>
              <Textarea rows={3} value={state.description} onChange={(e) => set("description", e.target.value)} />
              <p className="text-[11px] text-muted-foreground">{state.description.length} / 160 caractères</p>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Auteur</Label>
              <Input value={state.author} onChange={(e) => set("author", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">URL canonique du site</Label>
              <Input value={state.canonical_base} onChange={(e) => set("canonical_base", e.target.value)} placeholder="https://mon-domaine.fr" />
            </div>
          </Section>

          {/* Partage social */}
          <Section icon={Share2} title="Partage social">
            <div className="space-y-2">
              <Label className="text-xs">Image de partage (og:image)</Label>
              <div className="flex gap-2">
                <Input value={state.og_image} onChange={(e) => set("og_image", e.target.value)} placeholder="https://..." />
                <Button variant="outline" size="icon" onClick={() => setPickerOpen("og")} className="shrink-0">
                  <ImageIcon size={16} />
                </Button>
              </div>
              {state.og_image && (
                <img src={state.og_image} alt="Aperçu de l'image de partage" className="w-full h-36 object-cover rounded-lg border border-border" loading="lazy" />
              )}
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Compte Twitter / X</Label>
              <Input value={state.twitter_site} onChange={(e) => set("twitter_site", e.target.value)} placeholder="@moncompte" />
            </div>
            <div className="rounded-lg border border-border p-3 bg-background/40">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Aperçu du lien partagé</p>
              <p className="text-sm font-semibold text-foreground truncate">{state.site_title || "Titre du site"}</p>
              <p className="text-xs text-muted-foreground line-clamp-2">{state.description || "Description du site"}</p>
              <p className="text-[11px] text-primary truncate mt-1">{state.canonical_base || "https://..."}</p>
            </div>
          </Section>

          {/* Robots */}
          <Section icon={Bot} title="Indexation par défaut">
            <Toggle label="Indexer le site" description="index / noindex" checked={state.index_enabled} onChange={(v) => set("index_enabled", v)} />
            <Toggle label="Suivre les liens" description="follow / nofollow" checked={state.follow_enabled} onChange={(v) => set("follow_enabled", v)} />
            <Toggle label="Interdire le cache (noarchive)" checked={state.noarchive} onChange={(v) => set("noarchive", v)} />
            <Toggle label="Interdire l'indexation des images" checked={state.noimageindex} onChange={(v) => set("noimageindex", v)} />
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-xs">max-image-preview</Label>
                <Input value={state.max_image_preview} onChange={(e) => set("max_image_preview", e.target.value)} placeholder="large" />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">max-snippet</Label>
                <Input type="number" value={state.max_snippet} onChange={(e) => set("max_snippet", Number(e.target.value))} />
              </div>
            </div>
          </Section>

          {/* Vérifications + JSON-LD */}
          <Section icon={CheckCircle2} title="Vérifications & données structurées">
            <div className="space-y-2">
              <Label className="text-xs">Google Search Console</Label>
              <Input value={state.verif_google} onChange={(e) => set("verif_google", e.target.value)} placeholder="code de vérification" />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Bing</Label>
              <Input value={state.verif_bing} onChange={(e) => set("verif_bing", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Yandex</Label>
              <Input value={state.verif_yandex} onChange={(e) => set("verif_yandex", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Pinterest</Label>
              <Input value={state.verif_pinterest} onChange={(e) => set("verif_pinterest", e.target.value)} />
            </div>
            <Toggle label="Données structurées (JSON-LD)" description="Fiche Organization pour Google" checked={state.jsonld_enabled} onChange={(v) => set("jsonld_enabled", v)} />
            {state.jsonld_enabled && (
              <>
                <div className="space-y-2">
                  <Label className="text-xs">Nom de l'organisation</Label>
                  <Input value={state.organization_name} onChange={(e) => set("organization_name", e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">Logo</Label>
                  <div className="flex gap-2">
                    <Input value={state.organization_logo} onChange={(e) => set("organization_logo", e.target.value)} placeholder="https://..." />
                    <Button variant="outline" size="icon" onClick={() => setPickerOpen("logo")} className="shrink-0">
                      <ImageIcon size={16} />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </Section>

          {/* Sitemap & robots */}
          <Section icon={FileCode2} title="Sitemap & robots.txt">
            <Toggle label="Activer /sitemap.xml" checked={state.sitemap_enabled} onChange={(v) => set("sitemap_enabled", v)} />
            <Toggle label="Inclure les articles de blog" checked={state.sitemap_include_blog} onChange={(v) => set("sitemap_include_blog", v)} />
            <Toggle label="Inclure les pages personnalisées" checked={state.sitemap_include_pages} onChange={(v) => set("sitemap_include_pages", v)} />
            <Toggle label="Inclure les fiches produits" checked={state.sitemap_include_products} onChange={(v) => set("sitemap_include_products", v)} />
            <div className="space-y-2">
              <Label className="text-xs">Règles robots.txt additionnelles</Label>
              <Textarea rows={4} value={state.robots_extra} onChange={(e) => set("robots_extra", e.target.value)} placeholder={"User-agent: SomeBot\nDisallow: /"} className="font-mono text-xs" />
            </div>
            <Button variant="outline" onClick={() => void openPreview()} className="w-full gap-2">
              <Eye size={16} /> Prévisualiser le rendu servi
            </Button>
          </Section>

          {/* ANTI-SEO */}
          <div className="p-4 rounded-xl bg-card border border-destructive/40 space-y-4">
            <h3 className="text-sm font-semibold text-destructive flex items-center gap-2">
              <EyeOff size={16} /> Mode discret (ANTI-SEO)
            </h3>
            <Toggle
              danger
              label="Rendre le site invisible sur les moteurs"
              description="noindex + nofollow + robots.txt bloquant + sitemap vide + suppression des vérifications"
              checked={state.stealth_mode}
              onChange={(v) => set("stealth_mode", v)}
            />
            <Toggle
              label="Bloquer les robots d'IA"
              description="GPTBot, ClaudeBot, CCBot, PerplexityBot, Google-Extended, Bytespider…"
              checked={state.block_ai_bots}
              onChange={(v) => set("block_ai_bots", v)}
            />
            <Toggle
              label="Bloquer les aperçus sociaux"
              description="Twitter, Facebook, Discord, Telegram, WhatsApp, LinkedIn"
              checked={state.block_social_bots}
              onChange={(v) => set("block_social_bots", v)}
            />
            <div className="space-y-2">
              <Label className="text-xs">Chemins autorisés malgré le mode discret</Label>
              <Textarea
                rows={3}
                value={(state.stealth_exceptions || []).join("\n")}
                onChange={(e) => set("stealth_exceptions", e.target.value.split(/[\n,]/).map((v) => v.trim()).filter(Boolean))}
                placeholder={"/\n/blog"}
                className="font-mono text-xs"
              />
            </div>
          </div>

          {/* Audit */}
          <Section icon={AlertTriangle} title="Analyse SEO">
            <div className="space-y-2">
              {audit.map((row) => (
                <div key={row.label} className="flex items-center gap-2 text-xs">
                  {row.level === "ok" ? (
                    <CheckCircle2 size={14} className="text-green-500 shrink-0" />
                  ) : row.level === "warn" ? (
                    <AlertTriangle size={14} className="text-yellow-500 shrink-0" />
                  ) : (
                    <XCircle size={14} className="text-destructive shrink-0" />
                  )}
                  <span className="font-medium text-foreground">{row.label}</span>
                  <span className="text-muted-foreground truncate">— {row.detail}</span>
                </div>
              ))}
            </div>
          </Section>

          <Button onClick={() => void save()} disabled={saving} className="w-full gap-2">
            <Save size={16} /> {saving ? "Enregistrement..." : "Enregistrer la configuration SEO"}
          </Button>
        </div>
      )}

      <MediaLibraryPicker
        open={pickerOpen !== null}
        onClose={() => setPickerOpen(null)}
        accept="image"
        max={1}
        onSelect={handlePick}
      />

      <Dialog open={preview !== null} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-lg rounded-xl">
          <DialogHeader>
            <DialogTitle className="text-base">Aperçu servi aux moteurs</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-1">/robots.txt</p>
              <pre className="text-[11px] font-mono whitespace-pre-wrap bg-background/60 rounded-lg p-3 border border-border">{preview?.robots}</pre>
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-1">Balise robots</p>
              <pre className="text-[11px] font-mono whitespace-pre-wrap bg-background/60 rounded-lg p-3 border border-border">{`<meta name="robots" content="${preview?.head?.robots || ""}">`}</pre>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminSeo;
