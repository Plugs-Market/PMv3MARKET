import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * scripts/vps-install.sh est versionné dans un dépôt public : il ne doit
 * contenir aucune valeur de configuration, toutes lues dans un fichier externe.
 */
const CONFIG_NAMES = [
  "SHOP_DOMAIN", "API_DOMAIN", "SSL_EMAIL", "GIT_URL", "AES_ENCRYPTION_KEY", "POSTGRES_PASSWORD",
  "JWT_SECRET", "CLOUDFLARE_API_KEY", "LICENSE_API_KEY", "LICENSE_WEBHOOK_SECRET", "UPSTREAM_TOKEN", "GITHUB_TOKEN",
];

describe("script d'installation VPS versionné", () => {
  const script = readFileSync("scripts/vps-install.sh", "utf8");
  const launcher = readFileSync("scripts/vps-install-launcher.sh", "utf8");

  for (const file of ["scripts/vps-install.sh", "scripts/vps-install-launcher.sh"]) {
    it(`${file} est exécutable et syntaxiquement valide`, () => {
      expect(statSync(file).mode & 0o111).not.toBe(0);
      expect(() => execFileSync("bash", ["-n", file])).not.toThrow();
    });
  }

  it("lit sa configuration dans un fichier externe", () => {
    expect(script).toContain('. "$PMV2_INSTALL_CONFIG"');
  });

  it("n'affecte aucune valeur littérale à une variable de configuration", () => {
    const literal = new RegExp(String.raw`^\s*(?:export\s+)?(${CONFIG_NAMES.join("|")})=(['"])[^'"$]+\2\s*$`, "m");
    expect(literal.exec(script)?.[0] ?? null).toBeNull();
  });

  it("ne contient ni jeton, ni clé, ni adresse e-mail", () => {
    for (const text of [script, launcher]) {
      expect(text).not.toMatch(/github_pat_[A-Za-z0-9]|pmk_live_[a-f0-9]{8}|GOCSPX-[A-Za-z0-9]|eyJhbGciOi[A-Za-z0-9]|BEGIN [A-Z ]*PRIVATE KEY/);
      expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@(?!localhost)[A-Za-z0-9-]+\.[a-z]{2,}/);
    }
  });

  it("Caddy vise le Kong de la boutique par son nom unique, jamais « kong » (nom partagé avec le panneau)", () => {
    expect(script).not.toMatch(/reverse_proxy\s+kong:8000/);
    expect(script).toContain("reverse_proxy pmv2-server-kong-1:8000");
  });

  it("boutique nommée : dossier, projet et réseau propres, site sur le Caddy commun", () => {
    expect(script).toContain('BASE="$SHOPS_ROOT/shops/$SHOP_ID"');
    expect(script).toContain('PROJECT="shop-$SHOP_ID"');
    expect(script).toContain('EDGE_NET="$PROJECT-edge"');
    expect(script).toContain('SITE_FILE="$EDGE_DIR/sites/$SHOP_ID.caddy"');
    expect(script).toContain("reverse_proxy $KONG_HOST:8000");
    // Le service Caddy propre à la boutique est retiré : seul le Caddy commun publie 80/443.
    expect(script).toContain('text.partition("\\n  caddy:\\n")');
    expect(launcher).toContain('SRC="/opt/pmv3-shops/shops/$PMV3_SHOP_ID/app-source"');
  });

  it("sans identifiant de boutique, l'installation reste celle d'une boutique par serveur", () => {
    expect(script).toContain("  BASE=/opt/pmv2-server\n");
    expect(script).toContain('PMV2_INSTALL_CONFIG="${PMV2_INSTALL_CONFIG:-/root/pmv2-install.env}"');
    expect(launcher).toContain("  SRC=/opt/pmv2-server/app-source\n");
  });

  it("outils pmv3 : une boutique précise sur un serveur à plusieurs boutiques", () => {
    const pmv3 = readFileSync("scripts/vps-tools/pmv3", "utf8");
    const tools = readFileSync("scripts/vps-tools/install.sh", "utf8");
    expect(() => execFileSync("bash", ["-n", "scripts/vps-tools/pmv3"])).not.toThrow();
    expect(() => execFileSync("bash", ["-n", "scripts/vps-tools/install.sh"])).not.toThrow();
    expect(pmv3).toContain('BASE="$SHOPS_ROOT/shops/$SHOP_ID"');
    expect(pmv3).toContain('LOCK="${PMV3_LOCK:-/run/pmv3-update.$SHOP_ID.lock}"');
    // Mise à jour d'une boutique nommée refusée si le script du panel ne vise pas son dossier.
    expect(pmv3).toContain("grep -q 'PMV3_BASE' \"$script\"");
    expect(tools).toContain("PathChanged=/opt/pmv3-shops/shops/%i/run/pmv3/$job.request");
    expect(tools).toContain("/usr/local/bin/pmv3 all backup");
  });

  it("le lanceur exécute une copie figée du script versionné", () => {
    expect(launcher).toContain('cp "$SRC/scripts/vps-install.sh" "$RUN"');
    expect(launcher).toContain('bash "$RUN" "$@"');
  });
});
