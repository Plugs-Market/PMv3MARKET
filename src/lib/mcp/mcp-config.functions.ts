import { createServerFn } from "@tanstack/react-start";

export const mcpConfigAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleMcpConfig } = await import("./mcp-config.server");
    return handleMcpConfig(data);
  });
