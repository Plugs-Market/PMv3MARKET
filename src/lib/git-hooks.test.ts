import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Crochet versionné (git config core.hooksPath scripts/git-hooks). */
describe("crochet post-commit : manifeste du kit vers PMV3 KEY", () => {
  const hook = "scripts/git-hooks/post-commit";
  it("est exécutable et syntaxiquement valide", () => {
    expect(statSync(hook).mode & 0o111).not.toBe(0);
    expect(() => execFileSync("bash", ["-n", hook])).not.toThrow();
  });
  it("ne réagit qu'au manifeste, lu dans le commit et jamais bloquant", () => {
    const src = readFileSync(hook, "utf8");
    expect(src).toContain('MANIFEST="src/lib/kit-schema-manifest.json"');
    expect(src).toContain('git show "HEAD:$MANIFEST"');
    expect(src).toContain("unset $(git rev-parse --local-env-vars)");
    expect(src.trimEnd().endsWith("exit 0")).toBe(true);
  });
});
