#!/usr/bin/env bash
# PMv3 MARKET — lanceur d'installation, installé en /root/pmv2-install.sh.
#   bash /root/pmv2-install.sh [options de scripts/vps-install.sh]
# Met le code à jour puis exécute une copie figée de scripts/vps-install.sh :
# le git pull ne peut pas réécrire le script pendant qu'il tourne. Les secrets
# restent dans /root/pmv2-install.env (root, 600), jamais dans un dépôt.
# Installation : install -m 700 scripts/vps-install-launcher.sh /root/pmv2-install.sh
set -euo pipefail
SRC=/opt/pmv2-server/app-source
export PMV2_INSTALL_CONFIG="${PMV2_INSTALL_CONFIG:-/root/pmv2-install.env}"
REMOTE="https://raw.githubusercontent.com/Plugs-Market/PMv3MARKET/main/scripts/vps-install.sh"
[ "$(id -u)" -eq 0 ] || { echo "Lancez ce script en root (sudo)."; exit 1; }
[ -f "$PMV2_INSTALL_CONFIG" ] || { echo "ÉCHEC : configuration introuvable ($PMV2_INSTALL_CONFIG)."; exit 1; }
RUN="$(mktemp)"; trap 'rm -f "$RUN"' EXIT
if [ -d "$SRC/.git" ]; then
  # Assistant d'identification déjà configuré dans le dépôt (jeton lu dans un fichier de secrets).
  git -C "$SRC" pull -q --ff-only || echo "  Avertissement : mise à jour du dépôt impossible, script local utilisé."
fi
if [ -f "$SRC/scripts/vps-install.sh" ]; then
  cp "$SRC/scripts/vps-install.sh" "$RUN"
else
  # Première installation : le dépôt n'est pas encore cloné.
  curl -fsS --max-time 30 "$REMOTE" -o "$RUN" || { echo "ÉCHEC : script d'installation introuvable."; exit 1; }
fi
bash "$RUN" "$@"
