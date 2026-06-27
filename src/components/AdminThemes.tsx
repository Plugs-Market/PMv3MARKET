import { useEffect, useState } from "react";
import { ArrowLeft, Check, Download, Palette, Power, RefreshCw, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface DbTheme {
  id: string;
  slug: string;
  name: string;
  version: string;
  kind: "builtin" | "remote";
  description: string | null;
  preview_url: string | null;
  enabled: boolean;
  source_url: string | null;
  manifest: any;
  installed_at: string;
}

const AdminThemes = ({ onBack }: { onBack: () => void }) => {
  const { toast } = useToast();
  const [themes, setThemes] = useState<DbTheme[]>([]);
  const [defaultSlug, setDefaultSlug] = useState<string>("neon");
  const [loading, setLoading] = useState(true);
  const [installUrl, setInstallUrl] = useState("");
  const [busy, setBusy] = useState(false);

  const call = async (action: string, payload: Record<string, unknown> = {}) => {
    const session_token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("themes-admin", {
      body: { action, session_token, ...payload },
    });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || "Erreur");
    return data;
  };

  const load = async () => {
    setLoading(true);
    try {
      const [{ data: list }, { data: settings }] = await Promise.all([
        supabase.from("themes").select("*").order("kind").order("name"),
        supabase.from("site_settings").select("default_theme_slug").maybeSingle(),
      ]);
      setThemes((list as DbTheme[]) ?? []);
      setDefaultSlug(((settings as any)?.default_theme_slug as string) ?? "neon");
    } catch (e: any) {
      toast({ title: "Erreur", description: e?.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const setAsDefault = async (slug: string) => {
    setBusy(true);
    try {
      await call("set_default", { slug });
      setDefaultSlug(slug);
      toast({ title: "Thème par défaut mis à jour" });
    } catch (e: any) {
      toast({ title: "Erreur", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const toggleEnabled = async (t: DbTheme) => {
    setBusy(true);
    try {
      await call("toggle_enabled", { id: t.id });
      await load();
    } catch (e: any) {
      toast({ title: "Erreur", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const uninstall = async (t: DbTheme) => {
    if (t.kind === "builtin") {
      toast({ title: "Un thème intégré ne peut pas être désinstallé", variant: "destructive" });
      return;
    }
    if (!confirm(`Désinstaller "${t.name}" ?`)) return;
    setBusy(true);
    try {
      await call("uninstall", { id: t.id });
      await load();
      toast({ title: "Thème désinstallé" });
    } catch (e: any) {
      toast({ title: "Erreur", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const installFromUrl = async () => {
    const url = installUrl.trim();
    if (!url) return;
    if (!/^https:\/\//i.test(url)) {
      toast({ title: "URL invalide", description: "L'URL doit commencer par https://", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const data = await call("install", { url });
      toast({ title: "Thème installé", description: data.theme?.name });
      setInstallUrl("");
      await load();
    } catch (e: any) {
      toast({ title: "Échec de l'installation", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="sticky top-0 z-30 bg-background/90 backdrop-blur border-b border-border">
        <div className="px-4 py-3 flex items-center gap-3 max-w-3xl mx-auto">
          <button onClick={onBack} className="h-9 w-9 rounded-full bg-card flex items-center justify-center">
            <ArrowLeft size={18} />
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold flex items-center gap-2">
              <Palette size={18} /> Thèmes
            </h1>
            <p className="text-xs text-muted-foreground">
              Gérez les thèmes disponibles et le thème par défaut du site
            </p>
          </div>
          <button onClick={load} className="h-9 w-9 rounded-full bg-card flex items-center justify-center" disabled={loading}>
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-4 space-y-6">
        {/* Install from URL */}
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-semibold mb-2 flex items-center gap-2">
            <Download size={16} /> Installer un thème depuis une URL
          </h2>
          <p className="text-xs text-muted-foreground mb-3">
            Collez l'URL HTTPS d'un fichier <code>manifest.json</code>. Le thème
            doit étendre un thème intégré (neon / minimal) et n'apporte que du
            CSS + des tokens : aucun JavaScript externe n'est exécuté.
          </p>
          <div className="flex gap-2">
            <input
              type="url"
              placeholder="https://example.com/theme/manifest.json"
              value={installUrl}
              onChange={(e) => setInstallUrl(e.target.value)}
              className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
              disabled={busy}
            />
            <button
              onClick={installFromUrl}
              disabled={busy || !installUrl.trim()}
              className="rounded-xl bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold disabled:opacity-50"
            >
              Installer
            </button>
          </div>
        </section>

        {/* Liste des thèmes */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground px-1">
            Thèmes installés
          </h2>
          {loading && <div className="text-sm text-muted-foreground">Chargement…</div>}
          {!loading && themes.length === 0 && (
            <div className="text-sm text-muted-foreground">Aucun thème.</div>
          )}
          {themes.map((t) => {
            const isDefault = t.slug === defaultSlug;
            return (
              <div key={t.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold">{t.name}</h3>
                      <span className="text-[10px] uppercase tracking-wider bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
                        v{t.version}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
                        {t.kind === "builtin" ? "Intégré" : "Installé"}
                      </span>
                      {isDefault && (
                        <span className="text-[10px] uppercase tracking-wider bg-primary/15 text-primary px-2 py-0.5 rounded-full">
                          Défaut
                        </span>
                      )}
                      {!t.enabled && (
                        <span className="text-[10px] uppercase tracking-wider bg-destructive/15 text-destructive px-2 py-0.5 rounded-full">
                          Désactivé
                        </span>
                      )}
                    </div>
                    {t.description && (
                      <p className="text-xs text-muted-foreground mt-2">{t.description}</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 mt-3">
                  {!isDefault && (
                    <button
                      onClick={() => setAsDefault(t.slug)}
                      disabled={busy || !t.enabled}
                      className="text-xs rounded-full bg-primary text-primary-foreground px-3 py-1.5 font-semibold disabled:opacity-50 inline-flex items-center gap-1"
                    >
                      <Check size={12} /> Définir par défaut
                    </button>
                  )}
                  <button
                    onClick={() => toggleEnabled(t)}
                    disabled={busy || isDefault}
                    className="text-xs rounded-full bg-muted text-foreground px-3 py-1.5 font-semibold disabled:opacity-50 inline-flex items-center gap-1"
                    title={isDefault ? "Impossible de désactiver le thème par défaut" : ""}
                  >
                    <Power size={12} /> {t.enabled ? "Désactiver" : "Activer"}
                  </button>
                  {t.kind === "remote" && (
                    <button
                      onClick={() => uninstall(t)}
                      disabled={busy || isDefault}
                      className="text-xs rounded-full bg-destructive/15 text-destructive px-3 py-1.5 font-semibold disabled:opacity-50 inline-flex items-center gap-1"
                    >
                      <Trash2 size={12} /> Désinstaller
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      </main>
    </div>
  );
};

export default AdminThemes;
