import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/supabase/vite";

// Publie un fichier de découverte statique sur le domaine du site :
//   /.well-known/reseller-api.json  et  /reseller-api.json
// Il indique l'URL technique réelle de l'API revendeur, ce qui permet à une
// boutique partenaire d'utiliser l'URL de marque (https://mon-domaine/functions/v1/reseller-api)
// même si le domaine ne route pas /functions/v1 vers le backend.
function resellerDiscovery(supabaseUrl: string): Plugin {
  const payload = JSON.stringify(
    {
      endpoint: `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/reseller-api`,
      version: 1,
    },
    null,
    2,
  );
  const paths = ["/.well-known/reseller-api.json", "/reseller-api.json"];
  return {
    name: "reseller-api-discovery",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || "").split("?")[0];
        if (!paths.includes(url)) return next();
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(payload);
      });
    },
    generateBundle() {
      if (!supabaseUrl) return;
      for (const p of paths) {
        this.emitFile({ type: "asset", fileName: p.slice(1), source: payload });
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(),
    resellerDiscovery(env.VITE_SUPABASE_URL || ""),
    mcpPlugin(),
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  },
  // Empêche le pre-bundle de ffmpeg : sinon `new URL('./worker.js', import.meta.url)`
  // dans @ffmpeg/ffmpeg pointe vers un chemin de cache cassé et le worker ne charge jamais.
  optimizeDeps: {
    exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"],
  },
  worker: {
    format: "es",
  },
  };
});
