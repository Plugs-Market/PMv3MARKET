import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIR = "scripts/vps-tools";
const read = (f: string) => readFileSync(`${DIR}/${f}`, "utf8");
const SECRET_RE = /github_pat_[A-Za-z0-9]{10}|pmk_live_[a-f0-9]{8}|GOCSPX-|eyJhbGciOi|PRIVATE KEY/;

describe("outils d'administration du VPS (scripts/vps-tools)", () => {
  it("scripts exécutables et syntaxe bash valide", () => {
    for (const f of ["pmv3", "install.sh"]) {
      expect(statSync(`${DIR}/${f}`).mode & 0o111).not.toBe(0);
      execFileSync("bash", ["-n", `${DIR}/${f}`]);
    }
  });

  it("pmv3 : aide et commande inconnue", () => {
    expect(spawnSync("bash", [`${DIR}/pmv3`, "help"]).status).toBe(0);
    const bad = spawnSync("bash", [`${DIR}/pmv3`, "nimporte"]);
    expect(bad.status).toBe(1);
    expect(String(bad.stdout)).toContain("Commande inconnue");
  });

  it("pmv3 ne lit jamais le mot de passe de la base dans le shell de l'hôte", () => {
    const s = read("pmv3");
    expect(s).toContain(`sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump`);
    expect(s).not.toMatch(/env_get POSTGRES_PASSWORD|echo .*\$anon/);
    expect(s).toMatch(/flock -n 9/);
  });

  it("pmv3 doctor détecte un upstream Caddy au nom générique", () => {
    const s = read("pmv3");
    const re = new RegExp(s.match(/grep -nE '([^']+)'/)![1].replace(/ \+/g, " +"));
    expect(re.test("    reverse_proxy kong:8000")).toBe(true);
    expect(re.test("    reverse_proxy pmv2-server-kong-1:8000")).toBe(false);
  });

  it("garde-fous de Claude Code : secrets illisibles, destructions refusées", () => {
    const deny: string[] = JSON.parse(read("claude-settings.json")).permissions.deny;
    for (const f of ["/opt/pmv2-server/.env", "/opt/pmv2-server/credentials.txt", "/opt/pmv2-server/secrets/**", "/root/pmv2-install.env", "/root/pmv2-install.sh"]) {
      expect(deny).toContain(`Read(/${f})`);
    }
    expect(deny).toContain("Bash(docker compose down -v*)");
    expect(deny.some((d) => d.startsWith("Bash(rm -rf /opt/pmv2-server"))).toBe(true);
  });

  it("aucun secret dans les fichiers versionnés", () => {
    for (const f of ["pmv3", "install.sh", "CLAUDE.md", "claude-settings.json"]) expect(read(f)).not.toMatch(SECRET_RE);
  });

  it("le script d'installation lance les outils sans pouvoir échouer à cause d'eux", () => {
    const s = readFileSync("scripts/vps-install.sh", "utf8");
    expect(s).toMatch(/bash "\$SRC\/scripts\/vps-tools\/install\.sh" \|\| echo/);
    expect(s).toContain(': "${INSTALL_CLAUDE_CODE:=}" "${PMV3_DAILY_BACKUP:=}"');
    expect(read("install.sh")).toMatch(/exit 0\s*$/);
  });

  it("install.sh conserve les choix précédents quand rien n'est précisé", () => {
    const dir = mkdtempSync(join(tmpdir(), "pmv3-tools-"));
    const choices = join(dir, ".pmv3-tools");
    const run = (env: Record<string, string>) => {
      // Seule la lecture des choix est exécutée : rien n'est installé.
      const head = read("install.sh").split("printf 'INSTALL_CLAUDE_CODE")[0].replace(/^\[ "\$\(id -u\)".*$/m, "").replace("BASE=/opt/pmv2-server", `BASE=${dir}`);
      return execFileSync("bash", ["-c", `${head}\necho "$INSTALL_CLAUDE_CODE $PMV3_DAILY_BACKUP"`], { env: { PATH: process.env.PATH!, ...env } }).toString().trim();
    };
    expect(run({})).toBe("1 1");
    writeFileSync(choices, "INSTALL_CLAUDE_CODE=0\nPMV3_DAILY_BACKUP=1\n");
    expect(run({})).toBe("0 1");
    expect(run({ INSTALL_CLAUDE_CODE: "", PMV3_DAILY_BACKUP: "0" })).toBe("0 0");
    expect(run({ INSTALL_CLAUDE_CODE: "1" })).toBe("1 1");
  });

  it("pmv3 prune garde les plus récentes et ne touche qu'aux sauvegardes reconnues", () => {
    const dir = mkdtempSync(join(tmpdir(), "pmv3-prune-"));
    const dumps = ["20261201-041700", "20261202-041700", "20261203-041700", "20261204-041700"].map((t) => `pmv3-${t}.dump`);
    for (const f of dumps) writeFileSync(join(dir, f), "x");
    const updates = ["20261101T100000Z", "20261102T100000Z", "20261103T100000Z"];
    for (const d of updates) { mkdirSync(join(dir, d)); writeFileSync(join(dir, d, "pgdata.tgz"), "x"); }
    mkdirSync(join(dir, "20261001T100000Z")); // sans pgdata.tgz : pas une copie de mise à jour, gardé
    writeFileSync(join(dir, "manuel.dump"), "x"); // nom inconnu : gardé
    const r = spawnSync("bash", [`${DIR}/pmv3`, "prune"], {
      env: { PATH: process.env.PATH!, PMV3_BACKUPS_DIR: dir, PMV3_LOCK: join(dir, ".lock"), PMV3_KEEP_BACKUPS: "2", PMV3_KEEP_UPDATE_BACKUPS: "1" },
    });
    expect(r.status, String(r.stdout) + String(r.stderr)).toBe(0);
    expect(readdirSync(dir).filter((f) => f !== ".lock").sort()).toEqual(
      ["20261001T100000Z", "20261103T100000Z", "manuel.dump", "pmv3-20261203-041700.dump", "pmv3-20261204-041700.dump"],
    );
    const zero = spawnSync("bash", [`${DIR}/pmv3`, "prune"], { env: { PATH: process.env.PATH!, PMV3_BACKUPS_DIR: dir, PMV3_LOCK: join(dir, ".lock"), PMV3_KEEP_UPDATE_BACKUPS: "0" } });
    expect(zero.status).toBe(1);
    expect(existsSync(join(dir, "20261103T100000Z"))).toBe(true);
  });

  it("le nettoyage tourne chaque nuit, même sans sauvegarde quotidienne", () => {
    const s = read("install.sh");
    expect(s).toMatch(/pmv3 prune; \} >> \/var\/log\/pmv3-backup\.log/);
    expect(s).not.toMatch(/rm -f \/etc\/cron\.d\/pmv3-backup/);
  });

  it("relie le dossier de diagnostic au conteneur de la boutique sans casser docker-compose.yml", () => {
    const src = read("install.sh");
    const py = src.split("<<'PMV3_PY'\n")[1]!.split("\nPMV3_PY")[0]!;
    const dir = mkdtempSync(join(tmpdir(), "pmv3-compose-"));
    const run = (compose: string) => {
      const f = join(dir, "docker-compose.yml");
      writeFileSync(f, compose);
      const r = spawnSync("python3", ["-", f], { input: py });
      return { code: r.status, out: readFileSync(f, "utf8") };
    };
    const compose = "services:\n  kong:\n    image: kong\n  pmv2-app:\n    build: { context: ./app-source }\n    env_file: .env\n  caddy:\n    image: caddy:2\n    volumes:\n      - ./x:/y\n";
    const first = run(compose);
    expect(first.code).toBe(0);
    expect(first.out).toContain("  pmv2-app:\n    volumes: [./run/pmv3:/pmv3-run]\n    build:");
    expect(first.out.match(/pmv3-run/g)).toHaveLength(1);
    expect(run(first.out).code).toBe(3); // déjà fait : rien ne change
    expect(run(compose.replace("    env_file: .env\n", "    env_file: .env\n    volumes:\n      - ./a:/b\n")).code).toBe(2); // clé volumes existante : on ne touche à rien
  });

  it("diagnostic à distance : systemd surveille la demande et lance pmv3 doctor-report", () => {
    const src = read("install.sh");
    expect(src).toContain("PathChanged=/opt/pmv2-server/run/pmv3/$job.request");
    expect(src).toContain("for job in doctor backup update restart; do");
    expect(src).toContain("pmv3-restart.path");
    expect(src).toContain('for job in update restart; do : > "$BASE/run/pmv3/$job.enabled"');
    expect(src).toContain("ExecStart=/usr/local/bin/pmv3 $job-report");
    const pmv3 = read("pmv3");
    expect(pmv3).toContain("doctor-report) run_report doctor cmd_doctor ;;");
    expect(pmv3).toContain("backup-report) run_report backup cmd_backup ;;");
    expect(pmv3).toContain("update-report) run_report update cmd_update_panel ;;");
    expect(pmv3).toContain("restart-report) run_report restart cmd_restart_panel ;;");
    // Le redémarrage prend le même verrou que la mise à jour : jamais les deux à la fois.
    const restart = pmv3.slice(pmv3.indexOf("cmd_restart_panel() {"), pmv3.indexOf("run_report() {"));
    expect(restart).toContain("take_lock");
    // Une demande supprimée (systemd réagit aussi à la suppression) ne lance rien.
    expect(pmv3).toContain(`[ -s "$RUN_DIR/$job.request" ] || return 0`);
    const tmp = mkdtempSync(join(tmpdir(), "pmv3-norq-"));
    try {
      const fn = pmv3.slice(pmv3.indexOf("run_report() {"), pmv3.indexOf("\n}\n", pmv3.indexOf("run_report() {")) + 3);
      const r = spawnSync("bash", ["-c", `need_root() { :; }\nboom() { echo RAN; }\n${fn}\nRUN_DIR=${tmp}; run_report restart boom`], { encoding: "utf8" });
      expect(r.stdout).not.toContain("RAN");
      expect(existsSync(join(tmp, "restart.json"))).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    // La demande n'est jamais exécutée : seul un horodatage filtré est repris.
    expect(pmv3).toContain(`tr -dc '0-9A-Za-z:.+-'`);
  });

  it("mise à jour depuis le panel : seule une version x.y.z est acceptée", () => {
    const pmv3 = read("pmv3");
    const fn = pmv3.slice(pmv3.indexOf("cmd_update_panel() {"), pmv3.indexOf("run_report() {"));
    expect(fn).toContain("grep -qE '^[0-9]+\\.[0-9]+\\.[0-9]+$'");
    expect(fn).toContain('( cmd_update "$v" )');
    expect(fn).not.toMatch(/eval|bash -c|\$\(cat/);
    const dir = mkdtempSync(join(tmpdir(), "pmv3-upd-"));
    try {
      for (const [v, ok] of [["4.150.0", true], ["4.150.0; rm -rf /", false], ["$(id)", false], ["", false]] as const) {
        writeFileSync(join(dir, "update.version"), v);
        const script = `cmd_update() { echo "UPDATE:$1"; }\n${fn}\nRUN_DIR=${dir}; cmd_update_panel`;
        const r = spawnSync("bash", ["-c", script], { encoding: "utf8" });
        if (ok) expect(r.stdout.trim()).toBe(`UPDATE:${v}`);
        else expect(r.stdout).toContain("version demandée invalide");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
