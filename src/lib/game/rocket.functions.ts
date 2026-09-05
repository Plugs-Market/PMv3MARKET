import { createServerFn } from "@tanstack/react-start";

export const rocketState = createServerFn({ method: "POST" })
  .inputValidator((input: { session_token?: string | null }) => input ?? {})
  .handler(async ({ data }) => {
    const { rocketStateFor } = await import("./rocket.server");
    return rocketStateFor(data?.session_token ?? null);
  });

export const rocketPlaceBet = createServerFn({ method: "POST" })
  .inputValidator((input: { session_token?: string | null; amount?: number; auto_cashout?: number | null }) => input ?? {})
  .handler(async ({ data }) => {
    const { rocketPlaceBetFor } = await import("./rocket.server");
    return rocketPlaceBetFor(
      data?.session_token ?? null,
      Number(data?.amount ?? 0),
      data?.auto_cashout == null ? null : Number(data.auto_cashout),
    );
  });

export const rocketCashout = createServerFn({ method: "POST" })
  .inputValidator((input: { session_token?: string | null }) => input ?? {})
  .handler(async ({ data }) => {
    const { rocketCashoutFor } = await import("./rocket.server");
    return rocketCashoutFor(data?.session_token ?? null);
  });

export const rocketCancelBet = createServerFn({ method: "POST" })
  .inputValidator((input: { session_token?: string | null }) => input ?? {})
  .handler(async ({ data }) => {
    const { rocketCancelBetFor } = await import("./rocket.server");
    return rocketCancelBetFor(data?.session_token ?? null);
  });

export const rocketAdminStats = createServerFn({ method: "POST" })
  .inputValidator((input: { session_token?: string | null; period?: string }) => input ?? {})
  .handler(async ({ data }) => {
    const { rocketAdminStatsFor } = await import("./rocket.server");
    const period = ["24h", "7d", "30d", "all"].includes(String(data?.period)) ? (data!.period as "24h" | "7d" | "30d" | "all") : "7d";
    return rocketAdminStatsFor(data?.session_token ?? null, period);
  });

export const rocketAdminBankroll = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { session_token?: string | null; type?: string; amount?: number; note?: string | null }) => input ?? {},
  )
  .handler(async ({ data }) => {
    const { rocketBankrollAdjustFor } = await import("./rocket.server");
    const type = data?.type === "admin_withdraw" ? "admin_withdraw" : "admin_deposit";
    return rocketBankrollAdjustFor(data?.session_token ?? null, type, Number(data?.amount ?? 0), data?.note ?? null);
  });

export const rocketMyStats = createServerFn({ method: "POST" })
  .inputValidator((input: { session_token?: string | null }) => input ?? {})
  .handler(async ({ data }) => {
    const { rocketMyStatsFor } = await import("./rocket.server");
    return rocketMyStatsFor(data?.session_token ?? null);
  });
