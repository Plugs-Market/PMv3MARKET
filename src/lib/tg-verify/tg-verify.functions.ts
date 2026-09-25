import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const tgVerifyChallenge = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ initData: z.string().max(4096) }).parse(d))
  .handler(async ({ data }): Promise<any> => {
    const { createChallenge } = await import("./tg-verify.server");
    return createChallenge(data.initData);
  });

export const tgVerifySubmit = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({
      initData: z.string().max(4096),
      id: z.string().uuid(),
      x: z.number(),
      trace: z.array(z.object({ x: z.number(), t: z.number(), y: z.number().optional() })).max(600),
    }).parse(d),
  )
  .handler(async ({ data }): Promise<any> => {
    const { verifyChallenge } = await import("./tg-verify.server");
    return verifyChallenge(data);
  });
