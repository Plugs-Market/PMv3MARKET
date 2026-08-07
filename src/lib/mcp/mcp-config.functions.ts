import { createServerFn } from "@tanstack/react-start";

export const mcpConfigAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleMcpConfig } = await import("./mcp-config.server");
    return handleMcpConfig(data);
  });
