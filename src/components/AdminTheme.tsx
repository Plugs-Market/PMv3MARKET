import { useEffect, useState } from "react";
import { Save, Loader2, RotateCcw, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { applyTheme } from "@/hooks/useThemeSettings";

interface ThemeFields {
  background: string;
  foreground: string;
  primary_color: string;
  primary_foreground: string;
  secondary: string;
  accent: string;
  muted: string;
  muted_foreground: string;
  border: string;
  glow_violet: string;
  glow_blue: string;
  gradient_from: string;
  gradient_to: string;
}

// Defaults = couleurs actuelles de PLUGS MARKET (cf. src/index.css)
const DEFAULTS: ThemeFields = {
  background: "210 25% 8%",
  foreground: "0 0% 95%",
  primary_color: "265 85% 65%",
  primary_foreground: "0 0% 100%",
  secondary: "210 20% 16%",
  accent: "280 70% 60%",
  muted: "210 15% 20%",
  muted_foreground: "210 10% 55%",
  border: "265 30% 22%",
  glow_violet: "265 90% 70%",
  glow_blue: "220 85% 60%",
  gradient_from: "265 85% 65%",
  gradient_to: "220 85% 60%",
};

const PRESETS: { name: string; colors: ThemeFields }[] = [
  {
    name: "Cyan & Violet (défaut)",
    colors: DEFAULTS,
  },
  {
    name: "Néon Cyber",
    colors: { ...DEFAULTS, primary_color: "280 100% 60%", accent: "190 100% 55%", border: "280 60% 30%", glow_violet: "280 100% 65%", glow_blue: "190 100% 55%", gradient_from: "280 100% 60%", gradient_to: "190 100% 55%" },
  },
  {
    name: "Magie Noire",
    colors: { ...DEFAULTS, background: "0 0% 4%", foreground: "0 5% 92%", primary_color: "0 75% 45%", accent: "285 60% 40%", muted: "0 10% 14%", border: "0 40% 18%", glow_violet: "285 70% 50%", glow_blue: "0 80% 50%", gradient_from: "0 80% 45%", gradient_to: "285 60% 35%" },
  },
  {
    name: "Océan Profond",
    colors: { ...DEFAULTS, background: "215 50% 8%", primary_color: "200 100% 50%", accent: "180 90% 50%", border: "200 50% 25%", glow_violet: "220 100% 60%", glow_blue: "180 100% 55%", gradient_from: "200 100% 50%", gradient_to: "180 90% 55%" },
  },
];

const FIELDS: { key: keyof ThemeFields; label: string }[] = [
  { key: "background", label: "Fond" },
  { key: "foreground", label: "Texte principal" },
  { key: "primary_color", label: "Couleur principale" },
  { key: "primary_foreground", label: "Texte sur principale" },
  { key: "secondary", label: "Secondaire" },
  { key: "accent", label: "Accent" },
  { key: "muted", label: "Atténué" },
  { key: "muted_foreground", label: "Texte atténué" },
  { key: "border", label: "Bordures" },
  { key: "glow_violet", label: "Lueur violette" },
  { key: "glow_blue", label: "Lueur bleue" },
  { key: "gradient_from", label: "Dégradé (début)" },
  { key: "gradient_to", label: "Dégradé (fin)" },
];

const hslToHex = (hsl: string): string => {
  const m = hsl.trim().match(/^(\d+)\s+(\d+)%\s+(\d+)%$/);
  if (!m) return "#000000";
  const h = parseInt(m[1]) / 360, s = parseInt(m[2]) / 100, l = parseInt(m[3]) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

const hexToHsl = (hex: string): string => {
  const m = hex.replace("#", "").match(/.{2}/g);
  if (!m) return "0 0% 0%";
  const r = parseInt(m[0], 16) / 255, g = parseInt(m[1], 16) / 255, b = parseInt(m[2], 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
};

const AdminTheme = () => {
  const [theme, setTheme] = useState<ThemeFields>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const sessionToken = localStorage.getItem("plugs_market_token");

  useEffect(() => {
    supabase.functions.invoke("admin-website", { body: { action: "get_theme" } }).then(({ data }) => {
      if (data?.success && data.theme) {
        const t: any = data.theme;
        setTheme({
          background: t.background, foreground: t.foreground,
          primary_color: t.primary_color, primary_foreground: t.primary_foreground,
          secondary: t.secondary, accent: t.accent, muted: t.muted,
          muted_foreground: t.muted_foreground, border: t.border,
          glow_violet: t.glow_violet, glow_blue: t.glow_blue,
          gradient_from: t.gradient_from, gradient_to: t.gradient_to,
        });
      }
      setLoading(false);
    });
  }, []);

  const updateField = (k: keyof ThemeFields, v: string) => {
    const next = { ...theme, [k]: v };
    setTheme(next);
    applyTheme(next as any);
  };

  const applyPreset = (p: ThemeFields) => {
    setTheme(p);
    applyTheme(p as any);
    toast.success("Aperçu appliqué — n'oubliez pas de sauvegarder");
  };

  const resetDefaults = () => applyPreset(DEFAULTS);

  const save = async () => {
    if (!sessionToken) { toast.error("Non authentifié"); return; }
    setSaving(true);
    try {
      const { data } = await supabase.functions.invoke("admin-website", {
        body: { action: "update_theme", session_token: sessionToken, theme },
      });
      if (data?.success) {
        applyTheme(theme as any);
        try { localStorage.setItem("theme_settings_cache", JSON.stringify(theme)); } catch {}
        toast.success("Thème sauvegardé ✓");
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-center py-10 text-muted-foreground">Chargement…</div>;

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Palette size={16} className="text-primary" /> Palettes prédéfinies
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => applyPreset(p.colors)}
              className="p-3 rounded-lg border border-border hover:border-primary/60 transition text-left"
            >
              <div className="flex gap-1 mb-2">
                <span className="w-5 h-5 rounded" style={{ background: `hsl(${p.colors.primary_color})` }} />
                <span className="w-5 h-5 rounded" style={{ background: `hsl(${p.colors.accent})` }} />
                <span className="w-5 h-5 rounded" style={{ background: `hsl(${p.colors.background})` }} />
              </div>
              <p className="text-xs font-medium">{p.name}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
        <h3 className="text-sm font-semibold">Personnalisation</h3>
        <div className="space-y-3">
          {FIELDS.map(({ key, label }) => (
            <div key={key} className="flex items-center gap-3">
              <input
                type="color"
                value={hslToHex(theme[key])}
                onChange={(e) => updateField(key, hexToHsl(e.target.value))}
                className="w-10 h-10 rounded border border-border bg-transparent cursor-pointer shrink-0"
                aria-label={label}
              />
              <div className="flex-1 min-w-0">
                <Label className="text-[11px] text-muted-foreground">{label}</Label>
                <Input
                  value={theme[key]}
                  onChange={(e) => updateField(key, e.target.value)}
                  className="h-8 text-xs font-mono"
                  placeholder="265 85% 65%"
                />
              </div>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">Format HSL : <code>H S% L%</code> (ex: <code>265 85% 65%</code>)</p>
      </div>

      <div className="flex gap-2">
        <Button onClick={save} disabled={saving} className="flex-1 gap-2">
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Sauvegarder
        </Button>
        <Button onClick={resetDefaults} variant="outline" className="gap-2">
          <RotateCcw size={16} /> Reset
        </Button>
      </div>
    </div>
  );
};

export default AdminTheme;
