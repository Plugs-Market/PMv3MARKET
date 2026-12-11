#!/usr/bin/env bash
# PMv3 MARKET — outils d'administration du serveur, installés par le script d'installation :
#   - commande pmv3 (/usr/local/bin/pmv3) : état, diagnostic, journaux, sauvegarde, mise à jour ;
#   - sauvegarde quotidienne de la base et nettoyage des anciennes (/etc/cron.d/pmv3-backup :
#     7 sauvegardes quotidiennes et 3 copies de mise à jour gardées) ;
#   - Claude Code avec ses consignes (/opt/pmv2-server/CLAUDE.md) et ses garde-fous
#     (/opt/pmv2-server/.claude/settings.json : fichiers de secrets illisibles, commandes destructrices refusées).
# Idempotent. Options (variables d'environnement ou /root/pmv2-install.env) :
#   INSTALL_CLAUDE_CODE=0  ne pas installer Claude Code
#   PMV3_DAILY_BACKUP=0    pas de sauvegarde quotidienne
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# Boutique parmi plusieurs sur le serveur : PMV3_SHOP_ID=<id> (dossier /opt/pmv3-shops/shops/<id>).
SHOP_ID="${PMV3_SHOP_ID:-}"
if [ -n "$SHOP_ID" ]; then
  [[ "$SHOP_ID" =~ ^[a-z0-9][a-z0-9-]{0,28}[a-z0-9]$ ]] || { echo "Identifiant de boutique invalide."; exit 1; }
  BASE="/opt/pmv3-shops/shops/$SHOP_ID"
else
  BASE=/opt/pmv2-server
fi
[ "$(id -u)" -eq 0 ] || { echo "Lancez en root."; exit 1; }
# Choix mémorisés de la dernière installation : une mise à jour sans variables les conserve.
CHOICES="$BASE/.pmv3-tools"
if [ -f "$CHOICES" ]; then
  saved_claude=$(sed -n 's/^INSTALL_CLAUDE_CODE=\([01]\)$/\1/p' "$CHOICES")
  saved_backup=$(sed -n 's/^PMV3_DAILY_BACKUP=\([01]\)$/\1/p' "$CHOICES")
fi
INSTALL_CLAUDE_CODE="${INSTALL_CLAUDE_CODE:-${saved_claude:-1}}"
PMV3_DAILY_BACKUP="${PMV3_DAILY_BACKUP:-${saved_backup:-1}}"
printf 'INSTALL_CLAUDE_CODE=%s\nPMV3_DAILY_BACKUP=%s\n' "$INSTALL_CLAUDE_CODE" "$PMV3_DAILY_BACKUP" > "$CHOICES"

install -m 755 "$HERE/pmv3" /usr/local/bin/pmv3
echo "  Commande pmv3 installée (pmv3 help)."

install -m 644 "$HERE/CLAUDE.md" "$BASE/CLAUDE.md"
mkdir -p "$BASE/.claude"
install -m 644 "$HERE/claude-settings.json" "$BASE/.claude/settings.json"
echo "  Consignes et garde-fous de Claude Code à jour ($BASE/CLAUDE.md)."

# Chaque nuit : sauvegarde (si activée), puis nettoyage des anciennes sauvegardes (toujours).
if [ -n "$SHOP_ID" ]; then
  # Une seule tâche pour tout le serveur : les boutiques sont sauvegardées l'une après l'autre
  # (pmv3 all backup respecte PMV3_DAILY_BACKUP=0 de chaque boutique).
  mkdir -p /var/log/pmv3
  printf '%s\n' "# PMv3 MARKET — sauvegardes de toutes les boutiques du serveur (scripts/vps-tools/install.sh)" \
    "SHELL=/bin/bash" "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
    "17 4 * * * root { /usr/local/bin/pmv3 all backup; /usr/local/bin/pmv3 all prune; } >> /var/log/pmv3/backup.log 2>&1" > /etc/cron.d/pmv3-backup
  chmod 644 /etc/cron.d/pmv3-backup
  echo "  Sauvegarde de toutes les boutiques chaque nuit à 04:17, l'une après l'autre ($([ "$PMV3_DAILY_BACKUP" != "0" ] && echo "celle-ci comprise" || echo "sauf celle-ci"))."
else
BACKUP_LINE=""
[ "$PMV3_DAILY_BACKUP" != "0" ] && BACKUP_LINE="/usr/local/bin/pmv3 backup; "
printf '%s\n' "# PMv3 MARKET — sauvegardes de la base (scripts/vps-tools/install.sh)" \
  "SHELL=/bin/bash" "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
  "17 4 * * * root { ${BACKUP_LINE}/usr/local/bin/pmv3 prune; } >> /var/log/pmv3-backup.log 2>&1" > /etc/cron.d/pmv3-backup
chmod 644 /etc/cron.d/pmv3-backup
if [ "$PMV3_DAILY_BACKUP" != "0" ]; then
  echo "  Sauvegarde quotidienne de la base à 04:17 (7 dernières gardées)."
fi
echo "  Nettoyage automatique des anciennes sauvegardes à 04:17 (3 copies de mise à jour gardées)."
fi

# Bouton « Diagnostic du serveur » du panel : la boutique dépose une demande dans run/pmv3
# (monté dans son conteneur en /pmv3-run) ; systemd lance alors pmv3 doctor-report sur l'hôte.
# La boutique ne peut déclencher que ce diagnostic en lecture seule, rien d'autre.
mkdir -p "$BASE/run/pmv3"; chmod 755 "$BASE/run" "$BASE/run/pmv3"
if [ -f "$BASE/docker-compose.yml" ]; then
  cp -p "$BASE/docker-compose.yml" "$BASE/docker-compose.yml.pmv3-tools.bak"
  python3 - "$BASE/docker-compose.yml" <<'PMV3_PY'
import re, sys
p = sys.argv[1]; s = open(p).read()
if "/pmv3-run" in s: sys.exit(3)
m = re.search(r"^  pmv2-app:\n((?:    .*\n|[ \t]*\n)*)", s, re.M)
if not m or re.search(r"^    volumes:", m.group(1), re.M): sys.exit(2)
i = m.start() + len("  pmv2-app:\n")
open(p, "w").write(s[:i] + "    volumes: [./run/pmv3:/pmv3-run]\n" + s[i:])
PMV3_PY
  rc=$?
  if [ "$rc" = 0 ]; then
    if docker compose --project-directory "$BASE" -f "$BASE/docker-compose.yml" config -q >/dev/null 2>&1; then
      docker compose --project-directory "$BASE" -f "$BASE/docker-compose.yml" up -d pmv2-app >/dev/null 2>&1 \
        && echo "  Dossier de diagnostic relié à la boutique (conteneur recréé)." \
        || echo "  Avertissement : redémarrage de la boutique impossible (relancez : docker compose up -d pmv2-app)."
    else
      cp -p "$BASE/docker-compose.yml.pmv3-tools.bak" "$BASE/docker-compose.yml"
      echo "  Avertissement : docker-compose.yml non modifiable automatiquement (restauré)."
    fi
  elif [ "$rc" = 2 ]; then
    echo "  Avertissement : service pmv2-app non reconnu dans docker-compose.yml : diagnostic depuis le panel indisponible."
  fi
  rm -f "$BASE/docker-compose.yml.pmv3-tools.bak"
fi
if [ -n "$SHOP_ID" ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  # Plusieurs boutiques : unités modèles pmv3-<tâche>@.path/.service, une instance par boutique
  # (%i = identifiant) ; chaque boutique ne déclenche que ses propres tâches.
  for job in doctor backup update restart; do
    case "$job" in
      doctor) label="diagnostic"; timeout=180 ;;
      backup) label="sauvegarde de la base"; timeout=3600 ;;
      update) label="mise à jour du serveur"; timeout=7200 ;;
      restart) label="redémarrage des services"; timeout=600 ;;
    esac
    cat > "/etc/systemd/system/pmv3-$job@.service" <<UNIT
[Unit]
Description=PMv3 MARKET (%i) : $label demandé(e) depuis le panel PMV3 KEY
[Service]
Type=oneshot
Environment=PMV3_SHOP_ID=%i
ExecStart=/usr/local/bin/pmv3 $job-report
TimeoutStartSec=$timeout
UNIT
    cat > "/etc/systemd/system/pmv3-$job@.path" <<UNIT
[Unit]
Description=PMv3 MARKET (%i) : demandes de $label du panel PMV3 KEY
[Path]
PathChanged=/opt/pmv3-shops/shops/%i/run/pmv3/$job.request
[Install]
WantedBy=multi-user.target
UNIT
  done
  if systemctl daemon-reload && systemctl enable --now "pmv3-doctor@$SHOP_ID.path" "pmv3-backup@$SHOP_ID.path" "pmv3-update@$SHOP_ID.path" "pmv3-restart@$SHOP_ID.path" >/dev/null 2>&1; then
    for job in update restart; do : > "$BASE/run/pmv3/$job.enabled"; chmod 644 "$BASE/run/pmv3/$job.enabled"; done
    echo "  Vérification, sauvegarde, mise à jour et redémarrage à distance prêts pour $SHOP_ID (boutons du panel PMV3 KEY)."
  else
    echo "  Avertissement : services à distance (vérification, sauvegarde, mise à jour) non activés."
  fi
elif command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  # Une unité par tâche autorisée depuis le panel : diagnostic (lecture seule) et sauvegarde.
  for job in doctor backup update restart; do
    case "$job" in
      doctor) label="diagnostic"; timeout=180 ;;
      backup) label="sauvegarde de la base"; timeout=3600 ;;
      update) label="mise à jour du serveur"; timeout=7200 ;;
      restart) label="redémarrage des services"; timeout=600 ;;
    esac
    cat > "/etc/systemd/system/pmv3-$job.service" <<UNIT
[Unit]
Description=PMv3 MARKET : $label demandé(e) depuis le panel PMV3 KEY
[Service]
Type=oneshot
ExecStart=/usr/local/bin/pmv3 $job-report
TimeoutStartSec=$timeout
UNIT
    cat > "/etc/systemd/system/pmv3-$job.path" <<UNIT
[Unit]
Description=PMv3 MARKET : demandes de $label du panel PMV3 KEY
[Path]
PathChanged=/opt/pmv2-server/run/pmv3/$job.request
Unit=pmv3-$job.service
[Install]
WantedBy=multi-user.target
UNIT
  done
  if systemctl daemon-reload && systemctl enable --now pmv3-doctor.path pmv3-backup.path pmv3-update.path pmv3-restart.path >/dev/null 2>&1; then
    # Signale à la boutique que les boutons « Mettre à jour » et « Redémarrer » du panel peuvent être utilisés.
    for job in update restart; do : > "$BASE/run/pmv3/$job.enabled"; chmod 644 "$BASE/run/pmv3/$job.enabled"; done
    echo "  Vérification, sauvegarde, mise à jour et redémarrage à distance prêts (boutons du panel PMV3 KEY)."
  else
    echo "  Avertissement : services à distance (vérification, sauvegarde, mise à jour) non activés."
  fi
fi

if [ "$INSTALL_CLAUDE_CODE" = "0" ]; then
  echo "  Claude Code : non installé (INSTALL_CLAUDE_CODE=0)."
elif command -v claude >/dev/null 2>&1 || [ -x /root/.local/bin/claude ]; then
  echo "  Claude Code déjà installé : pmv3 claude pour l'ouvrir."
else
  # Installateur officiel d'Anthropic (binaire natif dans /root/.local/bin, mises à jour automatiques).
  if curl -fsSL --max-time 60 https://claude.ai/install.sh | bash >/tmp/pmv3-claude-install.log 2>&1 && [ -x /root/.local/bin/claude ]; then
    echo "  Claude Code installé : lancez pmv3 claude, puis connectez votre compte Claude au premier démarrage."
  else
    echo "  Avertissement : installation de Claude Code impossible (journal : /tmp/pmv3-claude-install.log)."
  fi
fi
if [ -x /root/.local/bin/claude ] && ! command -v claude >/dev/null 2>&1; then
  ln -sf /root/.local/bin/claude /usr/local/bin/claude
fi
exit 0
