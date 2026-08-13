#!/usr/bin/env bun
/**
 * Retire l'UI du panel admin d'un REMIX de ce projet.
 *
 *   bun scripts/strip-admin-ui.mjs          → applique le nettoyage
 *   bun scripts/strip-admin-ui.mjs --dry    → simulation (aucune écriture)
 *
 * Ne JAMAIS lancer ce script sur le projet source : il supprime définitivement
 * les composants du panel admin. Le pont d'intégration (panel-bridge), les
 * server functions, la base de données et tout le site public restent intacts,
 * afin que le remix puisse être piloté à distance par PMv2 KEY.
 */
import { readdirSync, readFileSync, writeFileSync, rmSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const DRY = process.argv.includes("--dry");
const COMPONENTS = "src/components";

/** Fichiers nommés Admin* mais utilisés par le SITE PUBLIC : à conserver. */
const KEEP_SEEDS = [
  "AdminPageBuilder.tsx", // PageBlockRenderer / normalizePageBlocks → /p/$slug
  "AdminHomePageConfig.tsx", // types + normalisation des blocs de la home
  "AdminLicenseGate.tsx", // contrôle de licence
];

/** Fermeture transitive : un fichier conservé peut importer d'autres Admin*. */
const KEEP = new Set();
{
  const queue = [...KEEP_SEEDS];
  while (queue.length) {
    const name = queue.shift();
    if (KEEP.has(name)) continue;
    KEEP.add(name);
    const path = join(COMPONENTS, name);
    if (!existsSync(path)) continue;
    const code = readFileSync(path, "utf8");
    for (const m of code.matchAll(/from "@\/components\/(Admin[A-Za-z0-9_]*)"/g)) {
      queue.push(`${m[1]}.tsx`);
    }
  }
}


const removed = [];
const patched = [];

function rm(path) {
  if (!existsSync(path)) return;
  if (!DRY) rmSync(path, { recursive: true, force: true });
  removed.push(path);
}

// 1) Suppression des composants admin
if (existsSync(COMPONENTS)) {
  for (const name of readdirSync(COMPONENTS)) {
    const full = join(COMPONENTS, name);
    if (statSync(full).isDirectory()) {
      if (name.startsWith("Admin")) rm(full);
      continue;
    }
    if (!name.startsWith("Admin") || !name.endsWith(".tsx")) continue;
    if (KEEP.has(name)) continue;
    rm(full);
  }
}

// 2) Recoudre le point d'entrée : ProfileSection.tsx
const PROFILE = join(COMPONENTS, "ProfileSection.tsx");
if (existsSync(PROFILE)) {
  let src = readFileSync(PROFILE, "utf8");
  const before = src;

  // 2a. Le lazy import pointe vers un fichier supprimé → stub local.
  src = src.replace(
    /const AdminPanel = lazy\(\(\) => import\("@\/components\/AdminPanel"\)\);\n/,
    "// Panel admin retiré de ce remix (voir scripts/strip-admin-ui.mjs)\n" +
      "const AdminPanel = (_props: Record<string, unknown>) => null;\n",
  );

  // 2b. Ne jamais rendre le panel, même via un deep link ?admin=...
  src = src.replace(
    /if \(showAdminPanel && \(appUser\?\.grade === "Admin"\) && onAdminBack\) \{/,
    'if (false && showAdminPanel && (appUser?.grade === "Admin") && onAdminBack) {',
  );

  // 2c. Masquer le bouton bouclier "Panel Admin" du profil.
  src = src.replace(
    /\{isAdmin && \(\n(\s*)<button\n\s*onClick=\{onOpenAdmin\}/,
    "{false && (\n$1<button\n$1  onClick={onOpenAdmin}",
  );

  if (src !== before) {
    if (!DRY) writeFileSync(PROFILE, src);
    patched.push(PROFILE);
  }
}

console.log(`\n${DRY ? "[SIMULATION] " : ""}UI du panel admin retirée`);
console.log(`  • ${removed.length} fichier(s)/dossier(s) supprimé(s)`);
for (const p of removed) console.log(`      - ${p}`);
console.log(`  • ${patched.length} fichier(s) recousu(s) : ${patched.join(", ") || "aucun"}`);
console.log(`  • conservés (utilisés par le site public) : ${[...KEEP].join(", ")}`);
console.log("\nÉtape suivante : relancer l'app et vérifier qu'aucune erreur d'import ne subsiste.\n");
