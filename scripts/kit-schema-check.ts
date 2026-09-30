/** 4.109.0 — échoue si l'empreinte n'est plus à jour (à lancer avant chaque version). */
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const before = readFileSync("src/lib/kit-schema-expected.json", "utf8");
const r = spawnSync("bun", ["scripts/kit-schema-snapshot.ts"], { stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);
if (readFileSync("src/lib/kit-schema-expected.json", "utf8") !== before) {
  console.error("Empreinte du schéma mise à jour : incluez-la dans la version.");
  process.exit(1);
}
console.log("Empreinte du schéma à jour.");
