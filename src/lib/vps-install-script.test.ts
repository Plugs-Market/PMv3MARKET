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

  it("le lanceur exécute une copie figée du script versionné", () => {
    expect(launcher).toContain('cp "$SRC/scripts/vps-install.sh" "$RUN"');
    expect(launcher).toContain('bash "$RUN" "$@"');
  });
});
