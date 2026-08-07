/**
 * Page de consentement OAuth 2.1 (serveur d'autorisation Lovable Cloud).
 * Route : /.lovable/oauth/consent?authorization_id=...
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, ShieldCheck, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

type OAuthApi = {
  getAuthorizationDetails: (id: string) => Promise<{ data: any; error: any }>;
  approveAuthorization: (id: string) => Promise<{ data: any; error: any }>;
  denyAuthorization: (id: string) => Promise<{ data: any; error: any }>;
};

const oauthApi = () => (supabase.auth as unknown as { oauth: OAuthApi }).oauth;

export default function OAuthConsent() {
  const [params] = useSearchParams();
  const authorizationId = params.get("authorization_id") ?? "";
  const [details, setDetails] = useState<any>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!authorizationId) {
        setError("Paramètre authorization_id manquant.");
        return;
      }
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session) {
        const next = window.location.pathname + window.location.search;
        window.location.href = `/oauth/login?next=${encodeURIComponent(next)}`;
        return;
      }
      setEmail(sess.session.user?.email ?? null);
      try {
        const { data, error: err } = await oauthApi().getAuthorizationDetails(authorizationId);
        if (!active) return;
        if (err) {
          setError(err.message);
          return;
        }
        const immediate = data?.redirect_url ?? data?.redirect_to;
        if (immediate && !data?.client) {
          window.location.href = immediate;
          return;
        }
        setDetails(data);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Erreur inconnue");
      }
    })();
    return () => {
      active = false;
    };
  }, [authorizationId]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = approve
        ? await oauthApi().approveAuthorization(authorizationId)
        : await oauthApi().denyAuthorization(authorizationId);
      if (err) {
        setError(err.message);
        setBusy(false);
        return;
      }
      const target = data?.redirect_url ?? data?.redirect_to;
      if (!target) {
        setError("Le serveur d'autorisation n'a renvoyé aucune redirection.");
        setBusy(false);
        return;
      }
      window.location.href = target;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur inconnue");
      setBusy(false);
    }
  };

  const clientName = details?.client?.name ?? details?.client?.client_name ?? "une application";
  const redirectUri = details?.client?.redirect_uri ?? details?.redirect_uri ?? null;
  const scopes: string[] = String(details?.scope ?? "")
    .split(" ")
    .filter(Boolean);

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10 bg-background">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl p-6 shadow-xl">
        {error ? (
          <div className="space-y-4 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-destructive" />
            <h1 className="text-lg font-semibold">Autorisation impossible</h1>
            <p className="text-sm text-muted-foreground break-words">{error}</p>
          </div>
        ) : !details ? (
          <div className="flex flex-col items-center gap-3 py-10">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">Chargement de la demande…</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="text-center space-y-2">
              <ShieldCheck className="mx-auto h-10 w-10 text-primary" />
              <h1 className="text-xl font-bold">Connecter {clientName}</h1>
              <p className="text-sm text-muted-foreground">
                {clientName} pourra utiliser les outils de cette boutique en votre nom.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm space-y-2">
              {email && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Compte</span>
                  <span className="font-medium break-all text-right">{email}</span>
                </div>
              )}
              {redirectUri && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Redirection</span>
                  <span className="font-mono text-xs break-all text-right">{redirectUri}</span>
                </div>
              )}
              {scopes.length > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Permissions</span>
                  <span className="text-right">{scopes.join(", ")}</span>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Cela ne contourne pas les règles d'accès de la boutique : les actions administrateur
              restent réservées aux comptes explicitement autorisés.
            </p>

            <div className="flex flex-col gap-2">
              <Button disabled={busy} onClick={() => decide(true)}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Autoriser"}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => decide(false)}>
                Annuler la connexion
              </Button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
