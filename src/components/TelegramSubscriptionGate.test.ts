/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { openTelegramUrl } from "@/components/TelegramSubscriptionGate";

describe("openTelegramUrl (4.67.0)", () => {
  beforeEach(() => {
    (globalThis as any).Telegram = undefined;
    Object.defineProperty(window, "location", { value: { href: "" }, writable: true, configurable: true });
  });

  it("retombe sur window.location.href quand openTelegramLink échoue", () => {
    (globalThis as any).Telegram = {
      WebApp: {
        openTelegramLink: () => {
          throw new Error("nope");
        },
      },
    };
    openTelegramUrl("https://t.me/backup_bot?start=sub");
    expect(window.location.href).toBe("https://t.me/backup_bot?start=sub");
  });

  it("utilise openTelegramLink quand l'API répond", () => {
    const spy = vi.fn();
    (globalThis as any).Telegram = { WebApp: { openTelegramLink: spy } };
    openTelegramUrl("https://t.me/main_bot?start=sub");
    expect(spy).toHaveBeenCalledWith("https://t.me/main_bot?start=sub");
    expect(window.location.href).toBe("");
  });
});
