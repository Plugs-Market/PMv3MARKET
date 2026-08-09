import { createServerFn } from "@tanstack/react-start";

/** État des migrations embarquées (réservé aux administrateurs). */
export const fetchMigrationStatus = createServerFn({ method: "POST" })
  .inputValidator((input: { token?: unknown }) => input ?? {})
  .handler(async ({ data }) => {
    const { requireAdmin } = await import("@/lib/server/session.server");
    await requireAdmin(data?.token);
    const { getMigrationStatus } = await import("./migration-runner.server");
    return getMigrationStatus();
  });

/** Applique les migrations en attente (déclenchement manuel depuis le panel). */
export const applyPendingMigrations = createServerFn({ method: "POST" })
  .inputValidator((input: { token?: unknown }) => input ?? {})
  .handler(async ({ data }) => {
    const { requireAdmin } = await import("@/lib/server/session.server");
    const user = await requireAdmin(data?.token);
    const { runPendingMigrations, getMigrationStatus } = await import("./migration-runner.server");
    const result = await runPendingMigrations(String((user as { pseudo?: string })?.pseudo || "admin"));
    return { result, status: await getMigrationStatus() };
  });

/** Marque toutes les migrations embarquées comme déjà appliquées (ligne de base). */
export const baselineAllMigrations = createServerFn({ method: "POST" })
  .inputValidator((input: { token?: unknown }) => input ?? {})
  .handler(async ({ data }) => {
    const { requireAdmin } = await import("@/lib/server/session.server");
    const user = await requireAdmin(data?.token);
    const { baselineMigrations, getMigrationStatus } = await import("./migration-runner.server");
    const result = await baselineMigrations(String((user as { pseudo?: string })?.pseudo || "admin"));
    return { result, status: await getMigrationStatus() };
  });

/** Action ciblée sur une migration : marquer appliquée, ou relancer après échec. */
export const updateMigrationEntry = createServerFn({ method: "POST" })
  .inputValidator((input: { token?: unknown; filename: string; action: "mark_applied" | "retry" }) => input)
  .handler(async ({ data }) => {
    const { requireAdmin } = await import("@/lib/server/session.server");
    const user = await requireAdmin(data?.token);
    const { setMigrationState, getMigrationStatus } = await import("./migration-runner.server");
    await setMigrationState(
      String(data.filename),
      data.action === "retry" ? "retry" : "mark_applied",
      String((user as { pseudo?: string })?.pseudo || "admin"),
    );
    return { status: await getMigrationStatus() };
  });

/** Déclenchement automatique côté serveur au premier rendu après déploiement. */
export const kickoffMigrations = createServerFn({ method: "GET" }).handler(async () => {
  const { ensureMigrationsAppliedOnce } = await import("./migration-runner.server");
  await ensureMigrationsAppliedOnce();
  return { ok: true as const };
});
