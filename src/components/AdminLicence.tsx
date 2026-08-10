import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft, KeyRound, RefreshCw, Copy, CheckCircle2, XCircle, AlertTriangle, Loader2, Globe2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { getLicenseInfo } from "@/lib/license.functions";

interface Props {
  onBack: () => void;
}

function SecretRow({ name, ok, required }: { name: string; ok: boolean; required?: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-border/60 bg-card/50 px-3 py-2.5">
      <div className="min-w-0">
        <p className="font-mono text-xs truncate">{name}</p>
        <p className="text-[11px] text-muted-foreground">{required ? "Obligatoire" : "Facultatif"}</p>
      </div>
      {ok ? (
        <span className="flex items-center gap-1 text-xs text-green-400 shrink-0">
          <CheckCircle2 size={14} /> Configuré
        </span>
      ) : (
        <span className={`flex items-center gap-1 text-xs shrink-0 ${required ? "text-destructive" : "text-muted-foreground"}`}>
          <XCircle size={14} /> Absent
        </span>
      )}
    </div>
  );
}

const AdminLicence = ({ onBack }: Props) => {
  const sessionToken = typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") : null;
  const fetchInfo = useServerFn(getLicenseInfo);
  const [refreshing, setRefreshing] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["licence-info"],
    queryFn: () => fetchInfo({ data: { sessionToken } }),
    staleTime: 30_000,
  });

  const webhookUrl =
    data?.webhook_url ??
    (typeof window !== "undefined" ? `${window.location.origin}/api/public/licence` : "");

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copié");
    } catch {
      toast.error("Copie impossible");
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchInfo({ data: { sessionToken, refresh: true } });
      await refetch();
      toast.success("Statut actualisé");
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setRefreshing(false);
    }
  };

  const lic = data?.license as any;
  const licError = lic && "error" in lic ? (lic.error as string) : null;

  const statusLabel = licError
    ? "Indisponible"
    : lic?.status === "active"
      ? "Active"
      : lic?.status === "suspended"
        ? "Suspendue"
        : lic?.status === "expired"
          ? "Expirée"
          : "Inconnue";

  const statusClass = licError
    ? "text-muted-foreground"
    : lic?.status === "active"
      ? "text-green-400"
      : "text-destructive";

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <KeyRound className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">My Licence</h2>
        <Button variant="ghost" size="icon" onClick={handleRefresh} className="ml-auto shrink-0" disabled={refreshing}>
          {refreshing ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
        </Button>
      </div>

      {isLoading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : (
        <div className="space-y-5">
          {/* Statut */}
          <section className="rounded-2xl border border-border/60 bg-card/60 p-4">
            <h3 className="text-sm font-semibold mb-3">Statut de la licence</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-[11px] text-muted-foreground">État</p>
                <p className={`font-semibold ${statusClass}`}>{statusLabel}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Formule</p>
                <p className="font-semibold">{lic?.app?.plan ?? "—"}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Application</p>
                <p className="font-semibold truncate">{lic?.app?.name ?? "—"}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Expiration</p>
                <p className="font-semibold">
                  {lic?.expires_at ? new Date(lic.expires_at).toLocaleDateString("fr-FR") : "—"}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-[11px] text-muted-foreground">Dernière vérification</p>
                <p className="font-semibold">
                  {lic?.checked_at ? new Date(lic.checked_at).toLocaleString("fr-FR") : "—"}
                </p>
              </div>
            </div>

            {licError && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-200">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  Le panneau de licence est injoignable ou la clé d'API est absente ({licError}). L'espace admin
                  reste accessible tant qu'aucun blocage n'est connu.
                </span>
              </div>
            )}

            {!licError && lic?.announcements?.length > 0 && (
              <div className="mt-3 space-y-2">
                {lic.announcements.map((a: any) => (
                  <div key={a.id} className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs">
                    <span className="font-semibold">{a.title}</span> — {a.body}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Webhook */}
          <section className="rounded-2xl border border-border/60 bg-card/60 p-4">
            <h3 className="text-sm font-semibold mb-1">URL de webhook de cette installation</h3>
            <p className="text-[11px] text-muted-foreground mb-3">
              À coller dans la fiche de votre application sur le panneau de licence.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs">
                {webhookUrl || "—"}
              </code>
              <Button variant="outline" size="icon" className="shrink-0" onClick={() => copy(webhookUrl)}>
                <Copy size={16} />
              </Button>
            </div>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
              <Globe2 size={13} />
              <span>Domaine détecté : {data?.host ?? "inconnu"}</span>
            </div>
          </section>

          {/* Secrets */}
          <section className="rounded-2xl border border-border/60 bg-card/60 p-4">
            <h3 className="text-sm font-semibold mb-1">Clés d'API de cette installation</h3>
            <p className="text-[11px] text-muted-foreground mb-3">
              Les valeurs ne sont jamais affichées. Ajoutez-les depuis les secrets de votre projet.
            </p>
            <div className="space-y-2">
              <SecretRow name="LICENSE_API_KEY" ok={!!data?.secrets?.LICENSE_API_KEY} required />
              <SecretRow name="LICENSE_WEBHOOK_SECRET" ok={!!data?.secrets?.LICENSE_WEBHOOK_SECRET} required />
              <SecretRow name="LICENSE_APP_VERSION" ok={!!data?.secrets?.LICENSE_APP_VERSION} />
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">
              Version transmise au panneau : <span className="font-mono">{data?.app_version ?? "—"}</span>
            </p>
          </section>

          {/* Aide */}
          <section className="rounded-2xl border border-border/60 bg-card/60 p-4 text-xs text-muted-foreground space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Mode d'emploi</h3>
            <p>1. Renseignez les secrets <span className="font-mono">LICENSE_API_KEY</span> et <span className="font-mono">LICENSE_WEBHOOK_SECRET</span> dans votre projet.</p>
            <p>2. Copiez l'URL de webhook ci-dessus dans la fiche de l'application sur {data?.panel_url ?? "le panneau de licence"}.</p>
            <p>3. Utilisez le même secret de webhook des deux côtés : les notifications sont signées en HMAC-SHA256.</p>
            <p>4. Si la licence est suspendue ou expirée, seul l'espace administrateur est bloqué : la boutique publique reste en ligne.</p>
          </section>
        </div>
      )}
    </div>
  );
};

export default AdminLicence;
