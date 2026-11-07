import { expect, it } from "vitest";
import { nextPaymentStatus } from "./payment-state";
it.each(["pending", "detected", "expired", "cancelled", undefined])("confirmation ne régresse pas vers %s", status => expect(nextPaymentStatus("confirmed", status)).toBe("confirmed"));
it("minuteur local ne confirme pas une expiration", () => expect(nextPaymentStatus("pending", undefined)).toBe("pending"));
it("confirmation serveur après expiration", () => expect(nextPaymentStatus("expired", "confirmed")).toBe("confirmed"));