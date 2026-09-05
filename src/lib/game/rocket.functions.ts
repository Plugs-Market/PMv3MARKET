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
