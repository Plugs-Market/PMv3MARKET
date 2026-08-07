// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/supabase/vite";

// Publie un fichier de découverte statique sur le domaine du site :
//   /.well-known/reseller-api.json  et  /reseller-api.json
// Il indique l'URL technique réelle de l'API revendeur, ce qui permet à une
// boutique partenaire d'utiliser l'URL de marque même si le domaine ne route
// pas /functions/v1 vers le backend.
function resellerDiscovery(): Plugin {
  const paths = ["/.well-known/reseller-api.json", "/reseller-api.json"];
  const build = (supabaseUrl: string) =>
    JSON.stringify(
      { endpoint: `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/reseller-api`, version: 1 },
      null,
      2,
    );
  return {
    name: "reseller-api-discovery",
    configureServer(server) {
      const payload = build(process.env["VITE_SUPABASE_URL"] || "");
      server.middlewares.use((req, res, next) => {
        const url = (req.url || "").split("?")[0] as string;
        if (!paths.includes(url)) return next();
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(payload);
      });
    },
    generateBundle() {
      const supabaseUrl = process.env["VITE_SUPABASE_URL"] || "";
      if (!supabaseUrl) return;
      const payload = build(supabaseUrl);
      for (const p of paths) {
        this.emitFile({ type: "asset", fileName: p.slice(1), source: payload });
      }
    },
  };
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    serverFns: {
      // Les mutations cross-site sont rejetées dans src/server.ts, avant le
      // routeur. Évite le middleware TanStack qui crée un cycle dans ce bundle.
      disableCsrfMiddlewareWarning: true,
    },
  },
  vite: {
    plugins: [resellerDiscovery(), mcpPlugin()],
    build: {
      // Vite 8/Rolldown peut séparer les helpers SSR `__exportAll` dans deux
      // chunks qui s'importent mutuellement. Le helper est alors lu avant son
      // initialisation et le Worker plante après une navigation/server-fn.
      // Conserver les déclarations pendant le bundling évite ce cycle.
      rollupOptions: {
        treeshake: false,
      },
    },
    // Empêche le pre-bundle de ffmpeg : sinon `new URL('./worker.js', import.meta.url)`
    // dans @ffmpeg/ffmpeg pointe vers un chemin de cache cassé.
    optimizeDeps: {
      exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"],
    },
    worker: {
      format: "es",
    },
  },
});
