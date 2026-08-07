/**
 * Connexion dédiée au serveur OAuth 2.1 (comptes techniques MCP).
 * Indépendante de l'authentification boutique (phrase de 16 mots).
 * Route : /oauth/login?next=/.lovable/oauth/consent?...
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, KeyRound } from "lucide-react";

const safeNext = (value: string | null): string => {
  if (!value) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
};

export default function OAuthLogin() {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) window.location.href = next;
    });
  }, [next]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "signin") {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
        window.location.href = next;
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}${next}` },
        });
        if (err) throw err;
        if (data.session) {
          window.location.href = next;
        } else {
          setInfo("Compte créé. Vérifiez votre e-mail pour confirmer, puis connectez-vous.");
          setMode("signin");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de la connexion");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10 bg-background">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl p-6 shadow-xl space-y-4"
      >
        <div className="text-center space-y-2">
          <KeyRound className="mx-auto h-9 w-9 text-primary" />
          <h1 className="text-lg font-bold">
            {mode === "signin" ? "Connexion OAuth" : "Créer le compte OAuth"}
          </h1>
          <p className="text-xs text-muted-foreground">
            Compte technique réservé aux connecteurs (MCP, assistants IA). Il est distinct de votre
            compte boutique.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="oauth-email">E-mail</Label>
          <Input
            id="oauth-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="oauth-password">Mot de passe</Label>
          <Input
            id="oauth-password"
            type="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
        </div>

        {error && <p className="text-sm text-destructive break-words">{error}</p>}
        {info && <p className="text-sm text-primary break-words">{info}</p>}

        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "signin" ? "Se connecter" : "Créer le compte"}
        </Button>

        <button
          type="button"
          className="w-full text-xs text-muted-foreground underline"
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setError(null);
            setInfo(null);
          }}
        >
          {mode === "signin" ? "Créer un compte OAuth" : "J'ai déjà un compte"}
        </button>
      </form>
    </main>
  );
}
