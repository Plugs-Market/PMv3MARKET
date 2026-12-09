// Configuration Vite de PMv3 MARKET (TanStack Start, rendu serveur Node via Nitro).
import { defineConfig, loadEnv, type Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import viteReact from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";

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

export default defineConfig(({ command, mode }) => {
  // Variables VITE_* injectées dans le code client (import.meta.env.VITE_…).
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const define = Object.fromEntries(
    Object.entries(env).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)]),
  );

  return {
    define,
    css: { transformer: "lightningcss" },
    resolve: {
      alias: { "@": `${process.cwd()}/src` },
      dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
    },
    optimizeDeps: { ignoreOutdatedRequests: true },
    plugins: [
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        // Le code serveur ne doit jamais partir dans le bundle navigateur.
        importProtection: { behavior: "error", client: { files: ["**/server/**"], specifiers: ["server-only"] } },
        // Point d'entrée serveur maison : shim SSR + capture des erreurs 500.
        server: { entry: "server" },
      }),
      // Rendu serveur autonome pour le VPS (NITRO_PRESET peut le remplacer).
      ...(command === "build" ? [nitro({ defaultPreset: "node-server" })] : []),
      viteReact(),
      resellerDiscovery(),
    ],
    server: { host: "::", port: 8080 },
    // Pré-bundle stable de React côté navigateur uniquement (le rendu serveur
    // ne doit pas être pré-bundlé, sinon la construction échoue).
    environments: {
      client: {
        optimizeDeps: {
          include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
        },
      },
    },
    worker: { format: "es" },
  };
});
