import { createServerFn } from "@tanstack/react-start";

export const btcWalletAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    (await import("@tanstack/react-start/server")).setResponseHeader("Cache-Control", "no-store");
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleBtcWallet } = await import("./btc-wallet.server");
    return handleBtcWallet((data ?? {}) as Record<string, any>);
  });

export const ethWalletAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    (await import("@tanstack/react-start/server")).setResponseHeader("Cache-Control", "no-store");
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleEthWallet } = await import("./eth-wallet.server");
    return handleEthWallet((data ?? {}) as Record<string, any>);
  });

export const ltcWalletAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    (await import("@tanstack/react-start/server")).setResponseHeader("Cache-Control", "no-store");
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleLtcWallet } = await import("./ltc-wallet.server");
    return handleLtcWallet((data ?? {}) as Record<string, any>);
  });

export const tonWalletAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    (await import("@tanstack/react-start/server")).setResponseHeader("Cache-Control", "no-store");
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleTonWallet } = await import("./ton-wallet.server");
    return handleTonWallet((data ?? {}) as Record<string, any>);
  });
