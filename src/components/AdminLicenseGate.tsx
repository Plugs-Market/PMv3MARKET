import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getLicense } from "@/lib/license.functions";

function useLicenseStatus() {
  const fetchLicense = useServerFn(getLicense);
  return useQuery({
    queryKey: ["license"],
    queryFn: () => fetchLicense(),
    refetchInterval: 5 * 60 * 1000,
    staleTime: 60 * 1000,
  });
}

export function AdminLicenseAnnouncements() {
  const { data } = useLicenseStatus();

  if (!data || "error" in data || data.announcements.length === 0) return null;

  return (
    <div className="space-y-3 mb-6">
      {data.announcements.map((a) => (
        <div
          key={a.id}
          className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground"
        >
          <span className="font-semibold">{a.title}</span> — {a.body}
        </div>
      ))}
    </div>
  );
}

export function AdminLicenseGate({ children }: { children: ReactNode }) {
  const { data } = useLicenseStatus();

  // Pas encore chargé ou panel injoignable : on laisse passer (fail-open).
  if (!data || "error" in data) return <>{children}</>;

  if (data.blocked) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-destructive/40 bg-card/80 p-6 text-center backdrop-blur">
          <h2 className="text-lg font-semibold text-destructive">Panneau d'administration suspendu</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            {data.status === "expired"
              ? "Votre licence a expiré. Les fonctions d'administration sont désactivées jusqu'au renouvellement."
              : "Votre licence a été suspendue. Les fonctions d'administration sont désactivées."}
          </p>
          <p className="mt-4 text-xs text-muted-foreground">
            Le site public reste en ligne. Contactez votre fournisseur pour rétablir l'accès.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
