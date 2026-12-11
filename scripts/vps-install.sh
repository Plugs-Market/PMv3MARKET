#!/usr/bin/env bash
# PMv3 MARKET — installation / mise à jour sur VPS (Ubuntu 22.04 / 24.04)
# Script versionné (scripts/vps-install.sh) : il ne contient aucun secret.
# La configuration (domaines, e-mail, mots de passe, clés, jetons) est lue dans
# le fichier désigné par PMV2_INSTALL_CONFIG (défaut : /root/pmv2-install.env,
# root, 600). Lancement habituel : bash /root/pmv2-install.sh (lanceur
# scripts/vps-install-launcher.sh), qui exécute une copie figée de ce fichier.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

# Mode « boutique nommée » (plusieurs boutiques sur un même serveur) : PMV3_SHOP_ID=<identifiant>.
# Chaque boutique a son dossier /opt/pmv3-shops/shops/<id>, ses conteneurs (projet shop-<id>) et sa
# configuration /etc/pmv3-shops/<id>.env ; elle passe par le Caddy commun du serveur (shops-caddy).
# Sans identifiant : une seule boutique par serveur (/opt/pmv2-server), comportement historique.
SHOP_ID="${PMV3_SHOP_ID:-}"
if [ -n "$SHOP_ID" ]; then
  [[ "$SHOP_ID" =~ ^[a-z0-9][a-z0-9-]{0,28}[a-z0-9]$ ]] || { echo "ÉCHEC : identifiant de boutique invalide ($SHOP_ID) : 2 à 30 caractères a-z, 0-9 et tiret."; exit 1; }
  PMV2_INSTALL_CONFIG="${PMV2_INSTALL_CONFIG:-/etc/pmv3-shops/$SHOP_ID.env}"
else
  PMV2_INSTALL_CONFIG="${PMV2_INSTALL_CONFIG:-/root/pmv2-install.env}"
fi
[ -f "$PMV2_INSTALL_CONFIG" ] || { echo "ÉCHEC : configuration introuvable ($PMV2_INSTALL_CONFIG)."; exit 1; }
# shellcheck source=/dev/null
. "$PMV2_INSTALL_CONFIG"
# Facultatives : vides si absentes.
: "${CLOUDFLARE_API_KEY:=}" "${LICENSE_API_KEY:=}" "${LICENSE_WEBHOOK_SECRET:=}" "${UPSTREAM_TOKEN:=}" "${GITHUB_TOKEN:=}"
# Outils d'administration (scripts/vps-tools) : 0 pour ne pas installer Claude Code / la sauvegarde
# quotidienne ; vide = choix de l'installation précédente (1 la première fois).
: "${INSTALL_CLAUDE_CODE:=}" "${PMV3_DAILY_BACKUP:=}"
for v in SHOP_DOMAIN API_DOMAIN SSL_EMAIL GIT_URL AES_ENCRYPTION_KEY POSTGRES_PASSWORD JWT_SECRET; do
  [ -n "${!v:-}" ] || { echo "ÉCHEC : $v manquant dans $PMV2_INSTALL_CONFIG."; exit 1; }
done

SHOPS_ROOT=/opt/pmv3-shops
EDGE_DIR="$SHOPS_ROOT/edge"
EDGE_CADDY=shops-caddy
if [ -n "$SHOP_ID" ]; then
  BASE="$SHOPS_ROOT/shops/$SHOP_ID"
  PROJECT="shop-$SHOP_ID"
  EDGE_NET="$PROJECT-edge"
  APP_NET="${PROJECT}_default"
  APP_HOST="$PROJECT-pmv2-app-1"
  KONG_HOST="$PROJECT-kong-1"
  SHIELD_SNIPPET=cloudflare_only
  RERUN="PMV3_SHOP_ID=$SHOP_ID bash /root/pmv2-install.sh"
else
  BASE=/opt/pmv2-server
  APP_NET=""
  SHIELD_SNIPPET=pmv2_cloudflare_shield
  RERUN="bash /root/pmv2-install.sh"
fi
SRC="$BASE/app-source"
CADDY_LOG="/tmp/pmv2-caddy-validate${SHOP_ID:+.$SHOP_ID}.log"
# Serveur web devant la boutique : son propre Caddy (une boutique par serveur) ou le Caddy commun.
caddy_cmd() {
  if [ -n "$SHOP_ID" ]; then docker exec "$EDGE_CADDY" caddy "$@"
  else (cd "$BASE" && docker compose exec -T caddy caddy "$@"); fi
}
caddy_present() {
  if [ -n "$SHOP_ID" ]; then [ "$(docker inspect -f '{{.State.Running}}' "$EDGE_CADDY" 2>/dev/null)" = "true" ]
  else (cd "$BASE" && docker compose ps -q caddy 2>/dev/null | grep -q .); fi
}
# Fichier des réglages communs (bloc de compression) et fichier qui contient le site de la boutique.
caddy_main_file() { if [ -n "$SHOP_ID" ]; then echo "$EDGE_DIR/Caddyfile"; else echo "$BASE/caddy/Caddyfile"; fi; }
caddy_site_file() { if [ -n "$SHOP_ID" ]; then echo "$EDGE_DIR/sites/$SHOP_ID.caddy"; else echo "$BASE/caddy/Caddyfile"; fi; }
# Une seule boutique à la fois modifie le Caddy commun.
edge_lock() { if [ -n "$SHOP_ID" ]; then exec 9>"$EDGE_DIR/.lock"; flock 9; fi; }
edge_unlock() { if [ -n "$SHOP_ID" ]; then exec 9>&-; fi; }
[ "$(id -u)" -eq 0 ] || { echo "Lancez ce script en root (sudo)."; exit 1; }
# --verify-only : relance seulement l'attente de l'application et la vérification par le pont signé.
VERIFY_ONLY=0
SETTINGS_ONLY=0
for a in "$@"; do
  if [ "$a" = "--verify-only" ]; then VERIFY_ONLY=1; fi
  if [ "$a" = "--initial-settings-only" ]; then SETTINGS_ONLY=1; fi
done
# --initial-settings-only : reprend seulement les réglages initiaux inachevés (nouvelle boutique), sans migration ni reconstruction.
if [ "$SETTINGS_ONLY" = "1" ]; then
  [ -f "$BASE/docker-compose.yml" ] || { echo "ÉCHEC : aucune installation dans $BASE."; exit 1; }
  cd "$BASE"

APP_PORT=3000
bridge_call() {
  local action="$1" params="$2" ts nonce body sig net cid out
  BR_CODE=000; BR_CT=""; BR_BODY=""
  [ -n "$LICENSE_WEBHOOK_SECRET" ] || { BR_BODY='{"ok":false,"error":"LICENSE_WEBHOOK_SECRET absent"}'; BR_CT=application/json; return 0; }
  cid=$(cd "$BASE" && docker compose ps -q pmv2-app 2>/dev/null || true)
  [ -n "$cid" ] || return 0
  net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$cid" | awk '{print $1}')
  if [ -n "$APP_NET" ]; then net="$APP_NET"; fi
  ts=$(date +%s); nonce=$(openssl rand -hex 16)
  body=$(jq -cn --arg a "$action" --argjson p "$params" --arg t "$ts" --arg n "$nonce" '{protocol:1,action:$a,params:$p,timestamp:$t,nonce:$n}')
  sig=$(printf '%s.%s' "$ts" "$body" | LC_ALL=C openssl dgst -sha256 -hmac "$LICENSE_WEBHOOK_SECRET" -hex | sed 's/^.*= //')
  out=$(docker run --rm --network "$net" curlimages/curl:8.10.1 -s -m "${BRIDGE_MAX_TIME:-150}" -X POST \
    -H "Host: $SHOP_DOMAIN" -H 'content-type: application/json' \
    -H "x-license-signature: $sig" -H "x-license-timestamp: $ts" -H "x-license-nonce: $nonce" \
    -w '\n__PMV2__%{http_code} %{content_type}' \
    --data-binary "$body" "http://pmv2-app:$APP_PORT/api/public/panel-bridge" 2>/dev/null || true)
  case "$out" in *__PMV2__*) ;; *) return 0 ;; esac
  local meta="${out##*__PMV2__}"
  BR_BODY="${out%__PMV2__*}"; BR_BODY="${BR_BODY%$'\n'}"
  BR_CODE="${meta%% *}"; BR_CT="${meta#* }"
}
# Réponse JSON réelle (pas une page web Cloudflare ou de démarrage).
br_is_json() {
  case "$BR_CT" in application/json*) ;; *) return 1 ;; esac
  case "$(printf '%s' "$BR_BODY" | head -c 6 | tr 'A-Z' 'a-z')" in "<!"*|"<html"*) return 1 ;; esac
  printf '%s' "$BR_BODY" | jq -e 'type == "object"' >/dev/null 2>&1
}
short() { printf '%s' "$1" | tr '\n\r' '  ' | cut -c1-200; }
br_web_msg() {
  if [ "$BR_CODE" = "000" ]; then echo "Pas de réponse de l'application (conteneur arrêté ou en démarrage)"
  else echo "Le pont a répondu par une page web (code HTTP $BR_CODE), probablement Cloudflare ou l'application pas encore démarrée"; fi
}
# Appel avec reprises si la réponse n'est pas du JSON : 5 nouvelles tentatives (5, 10, 20, 40, 60 s).
bridge_retry() {
  local d
  bridge_call "$1" "$2"
  for d in 5 10 20 40 60; do
    br_is_json && return 0
    echo "  $(br_web_msg) — nouvel essai dans $d s"
    sleep "$d"
    bridge_call "$1" "$2"
  done
  br_is_json
}
br_accepted() { printf '%s' "$BR_BODY" | jq -e '(.ok == true or .success == true)' >/dev/null 2>&1; }
br_error() {
  if ! br_is_json; then short "$(br_web_msg)"; return 0; fi
  short "$(printf '%s' "$BR_BODY" | jq -r '.error // .code // (.data // {} | .error // .code) // (if (.data // .) | .ok == false then "ok=false" else "réponse inattendue" end)' 2>/dev/null)"
}
# Attente de l'application : toutes les 5 s, 180 s maximum, jusqu'à HTTP 200 en JSON.
wait_app() {
  # Délai réel (et non un compteur de tours) : un appel bloqué ne prolonge jamais l'attente au-delà de 180 s.
  local start=$SECONDS t=0
  while [ "$t" -le 180 ]; do
    BRIDGE_MAX_TIME=20 bridge_call kit.install.verify '{}'
    if [ "$BR_CODE" = "200" ] && br_is_json; then return 0; fi
    t=$((SECONDS - start))
    echo "  Démarrage de l'application… ($t s)"
    [ "$t" -le 180 ] && sleep 5
    t=$((SECONDS - start))
  done
  echo "  L'application ne répond pas : vérifiez que l'adresse de l'API (${API_DOMAIN:-voir .env}) pointe bien vers ce serveur."
  return 1
}
GREY=$(printf '\033[90m'); GREEN=$(printf '\033[32m'); RED=$(printf '\033[31m'); ORANGE=$(printf '\033[33m'); RESET=$(printf '\033[0m')
REPORT_FAIL=0
report_ok() { echo "  $GREEN✔ $1$RESET"; }
report_ko() { echo "  $RED✘ $1$RESET"; REPORT_FAIL=1; }
report_warn() { echo "  $ORANGE⚠ $1$RESET"; }
# Compression (kit >= 4.141.0) : UNIQUEMENT dans le serveur web devant la boutique, bloc délimité et idempotent.
PMV2_CMP_TYPES="text/plain text/css application/javascript application/json image/svg+xml application/xml"
caddy_cmp_block() {
  local enc="$1"
  cat <<CMPEOF
# PMV2 compression BEGIN
(pmv2_compression) {
    encode $enc {
        minimum_length 1024
        match {
            header Content-Type text/plain*
            header Content-Type text/css*
            header Content-Type text/html*
            header Content-Type application/javascript*
            header Content-Type application/json*
            header Content-Type image/svg+xml*
            header Content-Type application/xml*
        }
    }
    @pmv2_assets path /assets/*
    header @pmv2_assets {
        Cache-Control "public, max-age=31536000, immutable"
        defer
    }
    @pmv2_pages {
        not path /assets/* /api/* /_build/*
        not path_regexp \.[a-zA-Z0-9]+$
    }
    @pmv2_html path *.html
    header @pmv2_pages {
        Cache-Control "no-cache"
        defer
    }
    header @pmv2_html {
        Cache-Control "no-cache"
        defer
    }
}
# PMV2 compression END
CMPEOF
}
caddy_try() {
  caddy_cmd validate --adapter caddyfile --config /etc/caddy/Caddyfile >"$CADDY_LOG" 2>&1
}
apply_compression() {
  echo "==> Compression (serveur web devant la boutique)"
  local cf sf bak sbak="" tmp enc ok=0
  cf=$(caddy_main_file); sf=$(caddy_site_file)
  if [ -f "$cf" ] && [ -f "$sf" ] && caddy_present; then
    edge_lock
    bak="$cf.pmv2-bak.$(date +%s)"; cp "$cf" "$bak"
    if [ "$sf" != "$cf" ]; then sbak=$(mktemp); cp "$sf" "$sbak"; fi
    for enc in "zstd br gzip" "zstd gzip"; do
      tmp=$(mktemp)
      # Retire l'ancien bloc, réinsère le nouveau en tête (après le bloc d'options global).
      awk '/^# PMV2 compression BEGIN/{skip=1} !skip{print} /^# PMV2 compression END/{skip=0}' "$bak" > "$tmp.base"
      PMV2_BLK="$(caddy_cmp_block "$enc")" awk 'BEGIN{done=0} {print} !done && /^}/ {print ENVIRON["PMV2_BLK"]; done=1}' "$tmp.base" > "$tmp"
      grep -q '^# PMV2 compression BEGIN' "$tmp" || { caddy_cmp_block "$enc"; cat "$tmp.base"; } > "$tmp"
      cat "$tmp" > "$cf"; rm -f "$tmp" "$tmp.base"
      # import une seule fois dans le bloc du site boutique (même fichier, ou fichier du site sur le Caddy commun).
      if ! awk -v d="$SHOP_DOMAIN" '$1==d && $2=="{" {f=1; next} f && /import pmv2_compression/ {found=1} f && /^}/ {f=0} END{exit !found}' "$sf"; then
        awk -v d="$SHOP_DOMAIN" '{print} $1==d && $2=="{" {print "    import pmv2_compression"}' "$sf" > "$sf.pmv2-i" && cat "$sf.pmv2-i" > "$sf"; rm -f "$sf.pmv2-i"
      fi
      if caddy_try; then ok=1; break; fi
    done
    if [ "$ok" = "1" ] && caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
      report_ok "Compression Caddy active (encode $enc), cache /assets immuable, pages no-cache"
      [ "$enc" = "zstd gzip" ] && report_warn "Brotli indisponible dans Caddy : zstd + gzip utilisés"
    else
      cat "$bak" > "$cf"
      if [ -n "$sbak" ]; then cat "$sbak" > "$sf"; fi
      caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
      report_warn "Compression non appliquée : configuration Caddy refusée, ancienne configuration remise ($(short "$(tail -n 3 $CADDY_LOG 2>/dev/null)"))"
    fi
    ls -1t "$cf".pmv2-bak.* 2>/dev/null | tail -n +4 | xargs -r rm -f
    if [ -n "$sbak" ]; then rm -f "$sbak"; fi
    edge_unlock
  elif command -v nginx >/dev/null 2>&1 && [ -d /etc/nginx/conf.d ]; then
    local nf=/etc/nginx/conf.d/pmv2-compression.conf br=""
    if nginx -V 2>&1 | grep -qi brotli || ls /etc/nginx/modules-enabled/*brotli* >/dev/null 2>&1; then
      br="brotli on; brotli_comp_level 5; brotli_min_length 1024; brotli_types $PMV2_CMP_TYPES;"
    fi
    bak=""; [ -f "$nf" ] && { bak=$(mktemp); cp "$nf" "$bak"; }
    cat > "$nf" <<NGXEOF
# PMV2 compression BEGIN
gzip on; gzip_vary on; gzip_proxied any; gzip_comp_level 5; gzip_min_length 1024;
gzip_types $PMV2_CMP_TYPES;
$br
map "\$uri|\$sent_http_content_type" \$pmv2_cache_control {
    default "";
    "~^/assets/" "public, max-age=31536000, immutable";
    "~\|text/html" "no-cache";
}
add_header Cache-Control \$pmv2_cache_control;
# PMV2 compression END
NGXEOF
    if nginx -t >/tmp/pmv2-nginx-t.log 2>&1 && (nginx -s reload || systemctl reload nginx) >/dev/null 2>&1; then
      report_ok "Compression Nginx active (gzip$([ -n "$br" ] && echo " + brotli"))"
    else
      if [ -n "$bak" ]; then cp "$bak" "$nf"; else rm -f "$nf"; fi
      nginx -t >/dev/null 2>&1 && (nginx -s reload || systemctl reload nginx) >/dev/null 2>&1 || true
      report_warn "Compression non appliquée : nginx -t a échoué, ancienne configuration remise"
    fi
    [ -n "$bak" ] && rm -f "$bak"
  else
    echo "  ${GREY}○ Compression ignorée : aucun serveur web reconnu devant la boutique$RESET"
  fi
}
compression_check() {
  local hdr st msg
  hdr=$(curl -s -o /dev/null -D - -m 20 -H "Accept-Encoding: br, gzip" "https://$SHOP_DOMAIN/" 2>/dev/null || true)
  if printf '%s' "$hdr" | grep -qi '^content-encoding:'; then
    report_ok "Compression publique : $(printf '%s' "$hdr" | grep -i '^content-encoding:' | head -n1 | tr -d '\r')"
  else
    report_warn "Compression publique non détectée sur https://$SHOP_DOMAIN/ (avertissement uniquement)"
  fi
  bridge_retry kit.install.verify "$(jq -cn --arg u "https://$SHOP_DOMAIN/" '{site_url:$u}')" || true
  st=""; msg=""
  if br_is_json; then
    st=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .compression.status // empty' 2>/dev/null)
    msg=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .compression.message // empty' 2>/dev/null)
  fi
  case "$st" in
    ok) report_ok "Compression (kit.install.verify) : ok" ;;
    warning) report_warn "Compression (kit.install.verify) : $(short "${msg:-avertissement}")" ;;
    skipped) echo "  ${GREY}○ Compression (kit.install.verify) : ignorée${msg:+ — $(short "$msg")}$RESET" ;;
    *) echo "  ${GREY}○ Compression (kit.install.verify) : statut non renvoyé$RESET" ;;
  esac
}
# BTCPay (kit >= 4.142.0) dans le rapport de kit.install.verify : « Non configuré » en gris, jamais une erreur.
btcpay_verify_line() {
  local st=""
  if br_is_json; then
    st=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .btcpay | if type == "object" then (.status // (if .configured == true then "configured" elif .configured == false then "not_configured" else "" end)) else "" end' 2>/dev/null || true)
  fi
  case "$st" in
    configured|ok) report_ok "BTCPay : configuré" ;;
    error|failed) report_warn "BTCPay : vérification en erreur (avertissement uniquement)" ;;
    ""|not_configured|unconfigured|not_installed|disabled) echo "  ${GREY}○ BTCPay : Non configuré$RESET" ;;
    *) echo "  ${GREY}○ BTCPay : $(short "$st")$RESET" ;;
  esac
}
# Ordre : compression → attente de l'application → kit.cron.retarget → kit.install.verify → contrôle public facultatif.
kit_finalize() {
  local pub
  apply_compression
  if wait_app; then report_ok "Application prête (HTTP 200)"
  else report_ko "Application non prête après 180 s (HTTP $BR_CODE) : $(br_error)"; return 0; fi
  bridge_retry kit.cron.retarget '{"confirm":true}' || true
  if br_is_json && br_accepted; then report_ok "Tâches planifiées (kit.cron.retarget, HTTP $BR_CODE)"
  else report_ko "Tâches planifiées (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry kit.install.verify '{}' || true
  if br_is_json && br_accepted && printf '%s' "$BR_BODY" | jq -e '(.data // .) | .ok == true' >/dev/null 2>&1; then
    report_ok "Vérification de l'installation (kit.install.verify : ok=true, HTTP $BR_CODE)"
  else
    report_ko "Vérification de l'installation (HTTP $BR_CODE) : $(br_error)"
    if br_is_json; then short "$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | (.checks // .errors // empty) | tostring' 2>/dev/null)" | sed 's/^/     /'; fi
  fi
  btcpay_verify_line
  # Redimensionnement d'images (kit >= 4.140.0) : avertissement uniquement, jamais un échec.
  local api img
  api=$(grep -E '^API_DOMAIN=' "$BASE/.env" 2>/dev/null | head -n1 | cut -d= -f2- || true)
  if [ -n "$api" ]; then
    img=$(curl -sk -m 15 -w '\n%{http_code}' --resolve "$api:443:127.0.0.1" "https://$api/storage/v1/render/image/public/pmv2-check/none.png?width=16" 2>/dev/null || true)
    if [ "$(printf '%s' "$img" | tail -n1)" = "404" ] && ! printf '%s' "$img" | grep -qiE 'bucket not found|object not found|NoSuchBucket|NoSuchKey'; then
      report_warn "Redimensionnement d'images absent : images d'origine utilisées"
    else report_ok "Redimensionnement d'images disponible"; fi
  fi
  compression_check
  # Contrôle public facultatif : n'échoue jamais l'installation.
  pub=$(curl -s -o /dev/null -m 15 -w '%{http_code}' "https://$SHOP_DOMAIN/" 2>/dev/null || true)
  case "$pub" in
    521|522|525|526) report_warn "Adresse publique (HTTP $pub) : Cloudflare ne joint pas encore le VPS : vérifiez le DNS, le port 443 et le mode SSL \"Full (strict)\" une fois le certificat Caddy émis" ;;
    2??|3??) report_ok "Adresse publique joignable (HTTP $pub)" ;;
    *) report_warn "Adresse publique non vérifiée (HTTP ${pub:-000}) — contrôle facultatif" ;;
  esac
}


IS_DIR="$BASE/initial-settings"
is_data() { printf '%s' "$BR_BODY" | jq -c '(.data // .)' 2>/dev/null; }
is_ok() { br_is_json && br_accepted && ! printf '%s' "$BR_BODY" | jq -e '((.data // {}) | type == "object" and (.ok == false or (.error // null) != null))' >/dev/null 2>&1; }
is_step() {
  local id="$1" label="$2" action="$3" params="$4"
  if [ -f "$IS_DIR/$id.done" ]; then report_ok "$label (déjà enregistré)"; return 0; fi
  bridge_retry "$action" "$params" || true
  if is_ok; then date -u +%FT%TZ > "$IS_DIR/$id.done"; report_ok "$label (HTTP $BR_CODE)"
  else report_ko "$label (HTTP $BR_CODE) : $(br_error)"; fi
}
# BTCPay (kit >= 4.142.0) : désactivé par défaut sur une nouvelle boutique. Un kit plus ancien n'a pas
# cette action : étape sans objet (grise), jamais une erreur. Une clé ou un webhook existants ne sont pas touchés.
btcpay_unavailable() { [ "$BR_CODE" = "404" ] || printf '%s' "$BR_BODY" | grep -qiE 'unknown.?action|action inconnue|unsupported|not.?found'; }
btcpay_initial() {
  if [ -f "$IS_DIR/btcpay.done" ]; then report_ok "BTCPay désactivé (déjà enregistré)"; return 0; fi
  bridge_retry btcpay.settings.get '{}' || true
  if ! is_ok; then
    if btcpay_unavailable; then echo "  ${GREY}○ BTCPay : absent de ce kit (étape ignorée)$RESET"
    else report_ko "BTCPay : lecture des réglages (HTTP $BR_CODE) : $(br_error)"; fi
    return 0
  fi
  if [ "$(is_data | jq -r '.enabled // false')" = "false" ]; then
    date -u +%FT%TZ > "$IS_DIR/btcpay.done"; report_ok "BTCPay désactivé (valeur par défaut)"; return 0
  fi
  bridge_retry btcpay.settings.save '{"enabled":false}' || true
  if is_ok; then date -u +%FT%TZ > "$IS_DIR/btcpay.done"; report_ok "BTCPay désactivé (HTTP $BR_CODE)"
  else report_ko "BTCPay désactivé (HTTP $BR_CODE) : $(br_error)"; fi
}
initial_settings() {
  local c fail=0 codes
  if [ ! -f "$BASE/.fresh-install" ]; then report_warn "Réglages initiaux ignorés : boutique existante (pas une première installation)"; return 0; fi
  if [ -f "$IS_DIR/complete" ]; then report_ok "Réglages initiaux déjà enregistrés"; return 0; fi
  mkdir -p "$IS_DIR"; chmod 700 "$IS_DIR"
  echo "==> Réglages initiaux de la nouvelle boutique"
  is_step site "Accueil Home Page + affichage Grille" site.settings.save '{"home_layout":"home_page","default_view_mode":"grid"}'
  is_step theme "Thème Bulles" theme.set '{"slug":"bubbles"}'
  if [ ! -f "$IS_DIR/payments.done" ]; then
    bridge_retry shop.payments.list '{}' || true
    if is_ok; then
      codes=$(is_data | jq -r '.methods[]?.code // empty')
      for c in $codes; do
        [ "$c" = "btcpay" ] && continue
        # Retirés du kit 4.144.0 : ne jamais les créer/réactiver ni appeler leur mise à jour.
        case "$c" in btc|ltc|eth|ton) continue ;; esac
        if [ -f "$IS_DIR/payment-$c.done" ]; then continue; fi
        bridge_retry shop.payment.update "$(jq -cn --arg c "$c" '{code:$c,is_enabled:false}')" || true
        if is_ok; then date -u +%FT%TZ > "$IS_DIR/payment-$c.done"; report_ok "Paiement $c désactivé"
        else report_ko "Paiement $c (HTTP $BR_CODE) : $(br_error)"; fail=1; fi
      done
      [ "$fail" = "0" ] && date -u +%FT%TZ > "$IS_DIR/payments.done"
    else report_ko "Liste des paiements (HTTP $BR_CODE) : $(br_error)"; fi
  else report_ok "Modes de paiement désactivés (déjà enregistré)"; fi
  btcpay_initial
  is_step paypal "PayPal Friends & Family désactivé" shop.paypal_ff.update '{"is_active":false}'
  is_step meetup "Ticket de vérification MEET-UP désactivé" shop.contacts.ticket_set '{"enabled":false}'

  echo "  Relecture des réglages initiaux"
  local before=$REPORT_FAIL; REPORT_FAIL=0
  bridge_retry theme.list '{}' || true
  if is_ok && is_data | jq -e '((.active // .active_slug // (.active_theme // {}).slug // "") | tostring) == "bubbles"' >/dev/null 2>&1; then report_ok "Thème actif : bubbles"
  else report_ko "Thème actif différent de bubbles (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry site.settings.get '{}' || true
  if is_ok && is_data | jq -e '.settings.home_layout == "home_page" and .settings.default_view_mode == "grid"' >/dev/null 2>&1; then report_ok "Accueil home_page, affichage grid"
  else report_ko "Réglages du site non conformes (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry shop.payments.list '{}' || true
  if is_ok && is_data | jq -e '(.methods // []) | any(.code == "btcpay") and all(.code != "btc" and .code != "ltc" and .code != "eth" and .code != "ton") and (map(select(.code != "btcpay")) | all(.is_enabled == false))' >/dev/null 2>&1; then report_ok "v2 PAY présent, cryptos directes absentes et autres modes désactivés"
  else report_ko "Un mode de paiement reste actif (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry btcpay.settings.get '{}' || true
  if is_ok; then
    if is_data | jq -e '.enabled == false' >/dev/null 2>&1; then report_ok "BTCPay désactivé"
    else report_ko "BTCPay encore actif"; fi
  elif btcpay_unavailable; then echo "  ${GREY}○ BTCPay : absent de ce kit$RESET"
  else report_ko "BTCPay : relecture impossible (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry shop.paypal_ff.get '{}' || true
  if is_ok && is_data | jq -e '.settings.is_active == false' >/dev/null 2>&1; then report_ok "PayPal Friends & Family inactif"
  else report_ko "PayPal Friends & Family encore actif (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry shop.contacts.ticket_get '{}' || true
  if is_ok && is_data | jq -e '.enabled == false' >/dev/null 2>&1; then report_ok "Ticket MEET-UP désactivé"
  else report_ko "Ticket MEET-UP encore actif (HTTP $BR_CODE) : $(br_error)"; fi
  if [ "$REPORT_FAIL" = "0" ]; then
    date -u +%FT%TZ > "$IS_DIR/complete"; report_ok "Réglages initiaux enregistrés"
  else
    report_ko "Réglages initiaux incomplets — relancez : $RERUN --initial-settings-only"
  fi
  [ "$before" = "1" ] && REPORT_FAIL=1
  return 0
}

  if wait_app; then initial_settings; else report_ko "Application non prête (HTTP $BR_CODE)"; fi
  [ "$REPORT_FAIL" = "0" ] && exit 0 || exit 1
fi
if [ "$VERIFY_ONLY" = "1" ]; then
  [ -f "$BASE/docker-compose.yml" ] || { echo "ÉCHEC : aucune installation dans $BASE."; exit 1; }
  cd "$BASE"
  echo "==> Vérification seule (aucune migration, aucune reconstruction)"

APP_PORT=3000
bridge_call() {
  local action="$1" params="$2" ts nonce body sig net cid out
  BR_CODE=000; BR_CT=""; BR_BODY=""
  [ -n "$LICENSE_WEBHOOK_SECRET" ] || { BR_BODY='{"ok":false,"error":"LICENSE_WEBHOOK_SECRET absent"}'; BR_CT=application/json; return 0; }
  cid=$(cd "$BASE" && docker compose ps -q pmv2-app 2>/dev/null || true)
  [ -n "$cid" ] || return 0
  net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$cid" | awk '{print $1}')
  if [ -n "$APP_NET" ]; then net="$APP_NET"; fi
  ts=$(date +%s); nonce=$(openssl rand -hex 16)
  body=$(jq -cn --arg a "$action" --argjson p "$params" --arg t "$ts" --arg n "$nonce" '{protocol:1,action:$a,params:$p,timestamp:$t,nonce:$n}')
  sig=$(printf '%s.%s' "$ts" "$body" | LC_ALL=C openssl dgst -sha256 -hmac "$LICENSE_WEBHOOK_SECRET" -hex | sed 's/^.*= //')
  out=$(docker run --rm --network "$net" curlimages/curl:8.10.1 -s -m "${BRIDGE_MAX_TIME:-150}" -X POST \
    -H "Host: $SHOP_DOMAIN" -H 'content-type: application/json' \
    -H "x-license-signature: $sig" -H "x-license-timestamp: $ts" -H "x-license-nonce: $nonce" \
    -w '\n__PMV2__%{http_code} %{content_type}' \
    --data-binary "$body" "http://pmv2-app:$APP_PORT/api/public/panel-bridge" 2>/dev/null || true)
  case "$out" in *__PMV2__*) ;; *) return 0 ;; esac
  local meta="${out##*__PMV2__}"
  BR_BODY="${out%__PMV2__*}"; BR_BODY="${BR_BODY%$'\n'}"
  BR_CODE="${meta%% *}"; BR_CT="${meta#* }"
}
# Réponse JSON réelle (pas une page web Cloudflare ou de démarrage).
br_is_json() {
  case "$BR_CT" in application/json*) ;; *) return 1 ;; esac
  case "$(printf '%s' "$BR_BODY" | head -c 6 | tr 'A-Z' 'a-z')" in "<!"*|"<html"*) return 1 ;; esac
  printf '%s' "$BR_BODY" | jq -e 'type == "object"' >/dev/null 2>&1
}
short() { printf '%s' "$1" | tr '\n\r' '  ' | cut -c1-200; }
br_web_msg() {
  if [ "$BR_CODE" = "000" ]; then echo "Pas de réponse de l'application (conteneur arrêté ou en démarrage)"
  else echo "Le pont a répondu par une page web (code HTTP $BR_CODE), probablement Cloudflare ou l'application pas encore démarrée"; fi
}
# Appel avec reprises si la réponse n'est pas du JSON : 5 nouvelles tentatives (5, 10, 20, 40, 60 s).
bridge_retry() {
  local d
  bridge_call "$1" "$2"
  for d in 5 10 20 40 60; do
    br_is_json && return 0
    echo "  $(br_web_msg) — nouvel essai dans $d s"
    sleep "$d"
    bridge_call "$1" "$2"
  done
  br_is_json
}
br_accepted() { printf '%s' "$BR_BODY" | jq -e '(.ok == true or .success == true)' >/dev/null 2>&1; }
br_error() {
  if ! br_is_json; then short "$(br_web_msg)"; return 0; fi
  short "$(printf '%s' "$BR_BODY" | jq -r '.error // .code // (.data // {} | .error // .code) // (if (.data // .) | .ok == false then "ok=false" else "réponse inattendue" end)' 2>/dev/null)"
}
# Attente de l'application : toutes les 5 s, 180 s maximum, jusqu'à HTTP 200 en JSON.
wait_app() {
  # Délai réel (et non un compteur de tours) : un appel bloqué ne prolonge jamais l'attente au-delà de 180 s.
  local start=$SECONDS t=0
  while [ "$t" -le 180 ]; do
    BRIDGE_MAX_TIME=20 bridge_call kit.install.verify '{}'
    if [ "$BR_CODE" = "200" ] && br_is_json; then return 0; fi
    t=$((SECONDS - start))
    echo "  Démarrage de l'application… ($t s)"
    [ "$t" -le 180 ] && sleep 5
    t=$((SECONDS - start))
  done
  echo "  L'application ne répond pas : vérifiez que l'adresse de l'API (${API_DOMAIN:-voir .env}) pointe bien vers ce serveur."
  return 1
}
GREY=$(printf '\033[90m'); GREEN=$(printf '\033[32m'); RED=$(printf '\033[31m'); ORANGE=$(printf '\033[33m'); RESET=$(printf '\033[0m')
REPORT_FAIL=0
report_ok() { echo "  $GREEN✔ $1$RESET"; }
report_ko() { echo "  $RED✘ $1$RESET"; REPORT_FAIL=1; }
report_warn() { echo "  $ORANGE⚠ $1$RESET"; }
# Compression (kit >= 4.141.0) : UNIQUEMENT dans le serveur web devant la boutique, bloc délimité et idempotent.
PMV2_CMP_TYPES="text/plain text/css application/javascript application/json image/svg+xml application/xml"
caddy_cmp_block() {
  local enc="$1"
  cat <<CMPEOF
# PMV2 compression BEGIN
(pmv2_compression) {
    encode $enc {
        minimum_length 1024
        match {
            header Content-Type text/plain*
            header Content-Type text/css*
            header Content-Type text/html*
            header Content-Type application/javascript*
            header Content-Type application/json*
            header Content-Type image/svg+xml*
            header Content-Type application/xml*
        }
    }
    @pmv2_assets path /assets/*
    header @pmv2_assets {
        Cache-Control "public, max-age=31536000, immutable"
        defer
    }
    @pmv2_pages {
        not path /assets/* /api/* /_build/*
        not path_regexp \.[a-zA-Z0-9]+$
    }
    @pmv2_html path *.html
    header @pmv2_pages {
        Cache-Control "no-cache"
        defer
    }
    header @pmv2_html {
        Cache-Control "no-cache"
        defer
    }
}
# PMV2 compression END
CMPEOF
}
caddy_try() {
  caddy_cmd validate --adapter caddyfile --config /etc/caddy/Caddyfile >"$CADDY_LOG" 2>&1
}
apply_compression() {
  echo "==> Compression (serveur web devant la boutique)"
  local cf sf bak sbak="" tmp enc ok=0
  cf=$(caddy_main_file); sf=$(caddy_site_file)
  if [ -f "$cf" ] && [ -f "$sf" ] && caddy_present; then
    edge_lock
    bak="$cf.pmv2-bak.$(date +%s)"; cp "$cf" "$bak"
    if [ "$sf" != "$cf" ]; then sbak=$(mktemp); cp "$sf" "$sbak"; fi
    for enc in "zstd br gzip" "zstd gzip"; do
      tmp=$(mktemp)
      # Retire l'ancien bloc, réinsère le nouveau en tête (après le bloc d'options global).
      awk '/^# PMV2 compression BEGIN/{skip=1} !skip{print} /^# PMV2 compression END/{skip=0}' "$bak" > "$tmp.base"
      PMV2_BLK="$(caddy_cmp_block "$enc")" awk 'BEGIN{done=0} {print} !done && /^}/ {print ENVIRON["PMV2_BLK"]; done=1}' "$tmp.base" > "$tmp"
      grep -q '^# PMV2 compression BEGIN' "$tmp" || { caddy_cmp_block "$enc"; cat "$tmp.base"; } > "$tmp"
      cat "$tmp" > "$cf"; rm -f "$tmp" "$tmp.base"
      # import une seule fois dans le bloc du site boutique (même fichier, ou fichier du site sur le Caddy commun).
      if ! awk -v d="$SHOP_DOMAIN" '$1==d && $2=="{" {f=1; next} f && /import pmv2_compression/ {found=1} f && /^}/ {f=0} END{exit !found}' "$sf"; then
        awk -v d="$SHOP_DOMAIN" '{print} $1==d && $2=="{" {print "    import pmv2_compression"}' "$sf" > "$sf.pmv2-i" && cat "$sf.pmv2-i" > "$sf"; rm -f "$sf.pmv2-i"
      fi
      if caddy_try; then ok=1; break; fi
    done
    if [ "$ok" = "1" ] && caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
      report_ok "Compression Caddy active (encode $enc), cache /assets immuable, pages no-cache"
      [ "$enc" = "zstd gzip" ] && report_warn "Brotli indisponible dans Caddy : zstd + gzip utilisés"
    else
      cat "$bak" > "$cf"
      if [ -n "$sbak" ]; then cat "$sbak" > "$sf"; fi
      caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
      report_warn "Compression non appliquée : configuration Caddy refusée, ancienne configuration remise ($(short "$(tail -n 3 $CADDY_LOG 2>/dev/null)"))"
    fi
    ls -1t "$cf".pmv2-bak.* 2>/dev/null | tail -n +4 | xargs -r rm -f
    if [ -n "$sbak" ]; then rm -f "$sbak"; fi
    edge_unlock
  elif command -v nginx >/dev/null 2>&1 && [ -d /etc/nginx/conf.d ]; then
    local nf=/etc/nginx/conf.d/pmv2-compression.conf br=""
    if nginx -V 2>&1 | grep -qi brotli || ls /etc/nginx/modules-enabled/*brotli* >/dev/null 2>&1; then
      br="brotli on; brotli_comp_level 5; brotli_min_length 1024; brotli_types $PMV2_CMP_TYPES;"
    fi
    bak=""; [ -f "$nf" ] && { bak=$(mktemp); cp "$nf" "$bak"; }
    cat > "$nf" <<NGXEOF
# PMV2 compression BEGIN
gzip on; gzip_vary on; gzip_proxied any; gzip_comp_level 5; gzip_min_length 1024;
gzip_types $PMV2_CMP_TYPES;
$br
map "\$uri|\$sent_http_content_type" \$pmv2_cache_control {
    default "";
    "~^/assets/" "public, max-age=31536000, immutable";
    "~\|text/html" "no-cache";
}
add_header Cache-Control \$pmv2_cache_control;
# PMV2 compression END
NGXEOF
    if nginx -t >/tmp/pmv2-nginx-t.log 2>&1 && (nginx -s reload || systemctl reload nginx) >/dev/null 2>&1; then
      report_ok "Compression Nginx active (gzip$([ -n "$br" ] && echo " + brotli"))"
    else
      if [ -n "$bak" ]; then cp "$bak" "$nf"; else rm -f "$nf"; fi
      nginx -t >/dev/null 2>&1 && (nginx -s reload || systemctl reload nginx) >/dev/null 2>&1 || true
      report_warn "Compression non appliquée : nginx -t a échoué, ancienne configuration remise"
    fi
    [ -n "$bak" ] && rm -f "$bak"
  else
    echo "  ${GREY}○ Compression ignorée : aucun serveur web reconnu devant la boutique$RESET"
  fi
}
compression_check() {
  local hdr st msg
  hdr=$(curl -s -o /dev/null -D - -m 20 -H "Accept-Encoding: br, gzip" "https://$SHOP_DOMAIN/" 2>/dev/null || true)
  if printf '%s' "$hdr" | grep -qi '^content-encoding:'; then
    report_ok "Compression publique : $(printf '%s' "$hdr" | grep -i '^content-encoding:' | head -n1 | tr -d '\r')"
  else
    report_warn "Compression publique non détectée sur https://$SHOP_DOMAIN/ (avertissement uniquement)"
  fi
  bridge_retry kit.install.verify "$(jq -cn --arg u "https://$SHOP_DOMAIN/" '{site_url:$u}')" || true
  st=""; msg=""
  if br_is_json; then
    st=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .compression.status // empty' 2>/dev/null)
    msg=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .compression.message // empty' 2>/dev/null)
  fi
  case "$st" in
    ok) report_ok "Compression (kit.install.verify) : ok" ;;
    warning) report_warn "Compression (kit.install.verify) : $(short "${msg:-avertissement}")" ;;
    skipped) echo "  ${GREY}○ Compression (kit.install.verify) : ignorée${msg:+ — $(short "$msg")}$RESET" ;;
    *) echo "  ${GREY}○ Compression (kit.install.verify) : statut non renvoyé$RESET" ;;
  esac
}
# BTCPay (kit >= 4.142.0) dans le rapport de kit.install.verify : « Non configuré » en gris, jamais une erreur.
btcpay_verify_line() {
  local st=""
  if br_is_json; then
    st=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .btcpay | if type == "object" then (.status // (if .configured == true then "configured" elif .configured == false then "not_configured" else "" end)) else "" end' 2>/dev/null || true)
  fi
  case "$st" in
    configured|ok) report_ok "BTCPay : configuré" ;;
    error|failed) report_warn "BTCPay : vérification en erreur (avertissement uniquement)" ;;
    ""|not_configured|unconfigured|not_installed|disabled) echo "  ${GREY}○ BTCPay : Non configuré$RESET" ;;
    *) echo "  ${GREY}○ BTCPay : $(short "$st")$RESET" ;;
  esac
}
# Ordre : compression → attente de l'application → kit.cron.retarget → kit.install.verify → contrôle public facultatif.
kit_finalize() {
  local pub
  apply_compression
  if wait_app; then report_ok "Application prête (HTTP 200)"
  else report_ko "Application non prête après 180 s (HTTP $BR_CODE) : $(br_error)"; return 0; fi
  bridge_retry kit.cron.retarget '{"confirm":true}' || true
  if br_is_json && br_accepted; then report_ok "Tâches planifiées (kit.cron.retarget, HTTP $BR_CODE)"
  else report_ko "Tâches planifiées (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry kit.install.verify '{}' || true
  if br_is_json && br_accepted && printf '%s' "$BR_BODY" | jq -e '(.data // .) | .ok == true' >/dev/null 2>&1; then
    report_ok "Vérification de l'installation (kit.install.verify : ok=true, HTTP $BR_CODE)"
  else
    report_ko "Vérification de l'installation (HTTP $BR_CODE) : $(br_error)"
    if br_is_json; then short "$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | (.checks // .errors // empty) | tostring' 2>/dev/null)" | sed 's/^/     /'; fi
  fi
  btcpay_verify_line
  # Redimensionnement d'images (kit >= 4.140.0) : avertissement uniquement, jamais un échec.
  local api img
  api=$(grep -E '^API_DOMAIN=' "$BASE/.env" 2>/dev/null | head -n1 | cut -d= -f2- || true)
  if [ -n "$api" ]; then
    img=$(curl -sk -m 15 -w '\n%{http_code}' --resolve "$api:443:127.0.0.1" "https://$api/storage/v1/render/image/public/pmv2-check/none.png?width=16" 2>/dev/null || true)
    if [ "$(printf '%s' "$img" | tail -n1)" = "404" ] && ! printf '%s' "$img" | grep -qiE 'bucket not found|object not found|NoSuchBucket|NoSuchKey'; then
      report_warn "Redimensionnement d'images absent : images d'origine utilisées"
    else report_ok "Redimensionnement d'images disponible"; fi
  fi
  compression_check
  # Contrôle public facultatif : n'échoue jamais l'installation.
  pub=$(curl -s -o /dev/null -m 15 -w '%{http_code}' "https://$SHOP_DOMAIN/" 2>/dev/null || true)
  case "$pub" in
    521|522|525|526) report_warn "Adresse publique (HTTP $pub) : Cloudflare ne joint pas encore le VPS : vérifiez le DNS, le port 443 et le mode SSL \"Full (strict)\" une fois le certificat Caddy émis" ;;
    2??|3??) report_ok "Adresse publique joignable (HTTP $pub)" ;;
    *) report_warn "Adresse publique non vérifiée (HTTP ${pub:-000}) — contrôle facultatif" ;;
  esac
}

  kit_finalize
  if [ "$REPORT_FAIL" = "0" ]; then echo "${GREEN}=== VÉRIFICATION RÉUSSIE ===${RESET}"; exit 0; fi
  echo "${RED}=== VÉRIFICATION NON VALIDÉE ===${RESET}"; exit 1
fi

trap 'echo "ÉCHEC à la ligne $LINENO — relancez le même lien ou : $RERUN"' ERR

echo "==> 1/9 Système, Docker, Caddy"

export DEBIAN_FRONTEND=noninteractive
pmv2_wait_packages() {
  python3 - "${PMV2_APT_WAIT_SECONDS:-1800}" "$@" <<'PKGPY'
import errno, fcntl, os, sys, time
limit = float(sys.argv[1])
paths = sys.argv[2:] or ["/var/lib/dpkg/lock-frontend", "/var/lib/dpkg/lock", "/var/lib/apt/lists/lock", "/var/cache/apt/archives/lock"]
start = time.monotonic()
last_notice = -30
while True:
    busy = False
    for path in paths:
        try:
            with open(path, "r+") as lock:
                try:
                    fcntl.lockf(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError as error:
                    if error.errno not in (errno.EACCES, errno.EAGAIN): raise
                    busy = True
        except FileNotFoundError:
            pass
    if not busy: break
    elapsed = time.monotonic() - start
    if elapsed >= limit:
        sys.exit("ÉCHEC : Ubuntu utilise encore ses paquets après le délai d'attente. Laissez finir la mise à jour puis relancez bash /root/pmv2-install.sh. Aucun verrou supprimé.")
    if elapsed - last_notice >= 30:
        print("Mise à jour Ubuntu en cours — attente sûre (%d s / %d s)…" % (elapsed, limit), flush=True)
        last_notice = elapsed
    time.sleep(min(5, max(0.01, limit - elapsed)))
PKGPY
}
pmv2_apt() {
  pmv2_wait_packages || return $?
  apt-get -y -q -o DPkg::Lock::Timeout=1800 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold "$@"
}

APT=pmv2_apt
pmv2_wait_packages
dpkg --configure -a
$APT update
$APT install --no-install-recommends ca-certificates curl gnupg git openssl jq tmux
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi
docker compose version >/dev/null 2>&1 || $APT install docker-compose-plugin
if [ -n "$SHOP_ID" ]; then
  mkdir -p "$BASE/kong" "$BASE/pgdata" "$BASE/storage"
  caddy_present || { echo "ÉCHEC : Caddy commun ($EDGE_CADDY) absent ou arrêté : préparez d'abord le serveur de boutiques ($EDGE_DIR)."; exit 1; }
  edge_lock
  # Réseau réservé à cette boutique et au Caddy commun : les boutiques ne se voient pas entre elles.
  docker network inspect "$EDGE_NET" >/dev/null 2>&1 || docker network create --label pmv3.shop="$SHOP_ID" "$EDGE_NET" >/dev/null
  grep -qxF "$EDGE_NET" <<<"$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$EDGE_CADDY" | tr ' ' '\n')" || docker network connect "$EDGE_NET" "$EDGE_CADDY"
  # Rattachements gardés si le Caddy commun est recréé : un réseau par boutique.
  {
    echo "# Généré par l'installation des boutiques (scripts/vps-install.sh) : ne pas modifier."
    echo "services:"; echo "  caddy:"; echo "    networks:"; echo "      - shops_edge"
    for n in $(docker network ls --format '{{.Name}}' | grep -E '^shop-[a-z0-9-]+-edge$' | sort); do echo "      - $n"; done
    echo "networks:"
    for n in $(docker network ls --format '{{.Name}}' | grep -E '^shop-[a-z0-9-]+-edge$' | sort); do echo "  $n: { external: true, name: $n }"; done
  } > "$EDGE_DIR/docker-compose.override.yml"
  edge_unlock
else
  mkdir -p "$BASE/caddy" "$BASE/caddy/sites" "$BASE/kong" "$BASE/pgdata" "$BASE/storage"
  docker network inspect pmv3key_edge >/dev/null 2>&1 || docker network create pmv3key_edge >/dev/null
fi

echo "==> 2/9 Dépôt Git"
# Le jeton GitHub vit uniquement dans $BASE/secrets/github_token (root, 600) : jamais dans l'adresse,
# la configuration Git, la commande affichée ni l'historique. Git le relit via un assistant local.
export GIT_TERMINAL_PROMPT=0
mkdir -p "$BASE/secrets"; chmod 700 "$BASE/secrets"
GIT_HELPER="$BASE/secrets/git-credential-pmv2"
if [ -n "$GITHUB_TOKEN" ]; then
  ( umask 077; printf '%s' "$GITHUB_TOKEN" > "$BASE/secrets/github_token" )
  cat > "$GIT_HELPER" <<'HELPER'
#!/bin/sh
[ "$1" = "get" ] || exit 0
echo "username=x-access-token"
printf 'password=%s
' "$(cat /opt/pmv2-server/secrets/github_token)"
HELPER
  sed -i "s#/opt/pmv2-server/secrets/github_token#$BASE/secrets/github_token#" "$GIT_HELPER"
  chmod 700 "$GIT_HELPER"
fi
unset GITHUB_TOKEN
git_auth() {
  if [ -f "$BASE/secrets/github_token" ]; then git -c credential.helper= -c credential.helper="$GIT_HELPER" "$@"; else git "$@"; fi
}
github_token_diag() {
  [ -f "$BASE/secrets/github_token" ] || return 0
  local repo hdr code
  repo=$(printf '%s' "$GIT_URL" | sed -E 's#^https://github.com/##; s#.git/?$##; s#/$##')
  hdr=$(mktemp); chmod 600 "$hdr"
  printf 'Authorization: Bearer %s
' "$(cat "$BASE/secrets/github_token")" > "$hdr"
  code=$(curl -s -o /dev/null -w '%{http_code}' -H @"$hdr" -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$repo" || echo 000)
  rm -f "$hdr"
  case "$code" in
    401) echo "ÉCHEC : Jeton GitHub expiré ou révoqué : demandez-en un nouveau à l'administrateur." ;;
    403|404) echo "ÉCHEC : Ce jeton n'a pas accès au dépôt de la boutique." ;;
    *) echo "  (réponse GitHub : $code)" ;;
  esac
}
if [ -d "$SRC/.git" ]; then
  git -C "$SRC" remote set-url origin "$GIT_URL"
  if ! git_auth -C "$SRC" pull --ff-only; then github_token_diag; echo "ÉCHEC : synchronisation du dépôt impossible."; exit 1; fi
else
  if ! git_auth clone "$GIT_URL" "$SRC"; then github_token_diag; echo "ÉCHEC : téléchargement du dépôt impossible."; exit 1; fi
fi
# Adresse sans identifiant et aucun jeton dans la configuration du dossier ; les synchronisations
# suivantes (git pull) relisent le jeton depuis le fichier de secrets via cet assistant.
git -C "$SRC" remote set-url origin "$GIT_URL"
git -C "$SRC" config --unset-all credential.helper 2>/dev/null || true
if [ -f "$BASE/secrets/github_token" ]; then git -C "$SRC" config credential.helper "$GIT_HELPER"; fi
if git -C "$SRC" config --list --local | grep -q 'github_pat_'; then echo "ÉCHEC : jeton détecté dans la configuration Git."; exit 1; fi
# Version du kit réellement présente dans le dépôt (comparaison numérique, jamais en dessous du minimum).
MIN_KIT='4.146.0'
REPO_KIT=$(grep -rhoE 'BRIDGE_KIT_VERSION *= *"[0-9]+\.[0-9]+\.[0-9]+"' "$SRC/src" 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | sort -V | tail -n 1 || true)
if [ -z "$REPO_KIT" ]; then
  echo "ÉCHEC : version du kit PMV2 introuvable dans le dépôt. Installez le kit $MIN_KIT (ou plus récent) sur la boutique, publiez, puis relancez."; exit 1
fi
if [ "$(printf '%s\n%s\n' "$MIN_KIT" "$REPO_KIT" | sort -V | head -n 1)" != "$MIN_KIT" ]; then
  echo "ÉCHEC : le dépôt contient le kit $REPO_KIT ; minimum exigé $MIN_KIT. Mettez la boutique à jour, publiez, puis relancez."; exit 1
fi
echo "  Kit du dépôt : $REPO_KIT (minimum $MIN_KIT)."

echo "==> 3/9 Jetons anon / service_role"
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
jwt() {
  local h p s
  h=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  p=$(printf '{"role":"%s","iss":"supabase","iat":%s,"exp":%s}' "$1" "$(date +%s)" "$(( $(date +%s) + 315360000 ))" | b64url)
  s=$(printf '%s.%s' "$h" "$p" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64url)
  printf '%s.%s.%s' "$h" "$p" "$s"
}
ANON_KEY=$(jwt anon)
SERVICE_ROLE_KEY=$(jwt service_role)

echo "==> 4/9 Fichiers de configuration"
umask 077
cat > "$BASE/.env" <<ENV
SHOP_DOMAIN=$SHOP_DOMAIN
API_DOMAIN=$API_DOMAIN
SITE_URL=https://$SHOP_DOMAIN
API_EXTERNAL_URL=https://$API_DOMAIN
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
JWT_SECRET=$JWT_SECRET
ANON_KEY=$ANON_KEY
SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
SUPABASE_URL=https://$API_DOMAIN
VITE_SUPABASE_URL=https://$API_DOMAIN
VITE_SUPABASE_PUBLISHABLE_KEY=$ANON_KEY
SUPABASE_PUBLISHABLE_KEY=$ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
AES_ENCRYPTION_KEY=$AES_ENCRYPTION_KEY
CLOUDFLARE_API_KEY=$CLOUDFLARE_API_KEY
LICENSE_API_KEY=$LICENSE_API_KEY
LICENSE_PANEL_URL=https://licence.pmv2.app
LICENSE_WEBHOOK_SECRET=$LICENSE_WEBHOOK_SECRET
UPSTREAM_TOKEN=$UPSTREAM_TOKEN
ENV
umask 022
cp "$BASE/.env" "$SRC/.env"

cat > "$SRC/Dockerfile.pmv2" <<'DOCKER'
# Construction avec les versions exactes verrouillées par la boutique (bun.lock) :
# « npm install » recalcule les dépendances et échoue sur des conflits de versions.
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN npm install -g bun@1 --no-audit --no-fund
COPY . .
RUN if [ -f bun.lock ] || [ -f bun.lockb ]; then bun install --frozen-lockfile;     elif [ -f package-lock.json ]; then npm ci --no-audit --no-fund;     else npm install --legacy-peer-deps --no-audit --no-fund; fi
ENV NITRO_PRESET=node-server NODE_OPTIONS=--max-old-space-size=3072
RUN npm run build && test -f .output/server/index.mjs
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
COPY --from=build /app/.output ./.output
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
DOCKER
printf '%s\n' node_modules .git dist .output .wrangler > "$SRC/.dockerignore"


pmv2_ip2int() { local IFS=.; set -- $1; echo $(( ($1<<24) + ($2<<16) + ($3<<8) + $4 )); }
pmv2_is_cf_ip() {
  local ip="$1" cidr net bits ipi neti mask
  [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || return 1
  ipi=$(pmv2_ip2int "$ip")
  for cidr in 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22; do
    net=${cidr%/*}; bits=${cidr#*/}
    neti=$(pmv2_ip2int "$net"); mask=$(( (0xFFFFFFFF << (32-bits)) & 0xFFFFFFFF ))
    (( (ipi & mask) == (neti & mask) )) && return 0
  done
  return 1
}
pmv2_host_behind_cf() {
  local ips ip
  ips=$(getent ahostsv4 "$1" 2>/dev/null | awk '{print $1}' | sort -u)
  [ -n "$ips" ] || return 1
  for ip in $ips; do pmv2_is_cf_ip "$ip" || return 1; done
  return 0
}
SHOP_SHIELD=""; API_SHIELD=""
echo "==> Protection Cloudflare de l'IP du serveur"
if pmv2_host_behind_cf "$SHOP_DOMAIN"; then
  SHOP_SHIELD="import $SHIELD_SNIPPET"; echo "  $SHOP_DOMAIN : proxy Cloudflare détecté, accès direct à l'IP refusé."
else
  echo "  $SHOP_DOMAIN : pas derrière le proxy Cloudflare, laissé ouvert."
fi
if pmv2_host_behind_cf "$API_DOMAIN"; then
  API_SHIELD="import $SHIELD_SNIPPET"; echo "  $API_DOMAIN : proxy Cloudflare détecté, accès direct à l'IP refusé."
else
  echo "  $API_DOMAIN : pas derrière le proxy Cloudflare (nuage gris), laissé ouvert pour les médias."
fi

if [ -n "$SHOP_ID" ]; then
  # Plusieurs boutiques : un fichier pour cette boutique dans le Caddy commun, vérifié avant rechargement.
  SITE_FILE="$EDGE_DIR/sites/$SHOP_ID.caddy"
  edge_lock
  for d in "$SHOP_DOMAIN" "$API_DOMAIN"; do
    other=$(grep -lxF "$d {" "$EDGE_DIR"/sites/*.caddy 2>/dev/null | grep -vxF "$SITE_FILE" || true)
    if [ -n "$other" ]; then echo "ÉCHEC : $d est déjà servi par $(basename "$other" .caddy) sur ce serveur."; exit 1; fi
  done
  SITE_BAK=""; if [ -f "$SITE_FILE" ]; then SITE_BAK=$(mktemp); cp "$SITE_FILE" "$SITE_BAK"; fi
  SITE_CMP=""; if grep -q '^(pmv2_compression)' "$EDGE_DIR/Caddyfile"; then SITE_CMP="import pmv2_compression"; fi
  cat > "$SITE_FILE" <<SITE
# Boutique $SHOP_ID ($BASE) — régénéré à chaque installation : ne pas modifier à la main.
$SHOP_DOMAIN {
    $SHOP_SHIELD
    $SITE_CMP
    reverse_proxy $APP_HOST:3000 {
        header_up Host {host}
        header_up X-Forwarded-Host {host}
        header_up X-Forwarded-Proto https
        header_up -Origin
    }
}
$API_DOMAIN {
    $API_SHIELD
    reverse_proxy $KONG_HOST:8000
}
SITE
  if caddy_cmd validate --adapter caddyfile --config /etc/caddy/Caddyfile >"$CADDY_LOG" 2>&1 \
     && caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
    echo "  Site ajouté au Caddy commun : $SITE_FILE"
    if [ -n "$SITE_BAK" ]; then rm -f "$SITE_BAK"; fi
  else
    if [ -n "$SITE_BAK" ]; then cat "$SITE_BAK" > "$SITE_FILE"; rm -f "$SITE_BAK"; else rm -f "$SITE_FILE"; fi
    caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
    echo "ÉCHEC : configuration Caddy refusée, ancienne configuration remise ($(tail -n 3 "$CADDY_LOG" | tr '\n' ' ' | cut -c1-200))."; exit 1
  fi
  edge_unlock
else
cat > "$BASE/caddy/Caddyfile" <<CADDY
{
    email $SSL_EMAIL
}
(pmv2_cloudflare_shield) {
    @pmv2_not_cloudflare {
        not remote_ip 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32 127.0.0.1/8 ::1 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16
        not path /.well-known/acme-challenge/*
    }
    abort @pmv2_not_cloudflare
}
$SHOP_DOMAIN {
    $SHOP_SHIELD
    reverse_proxy pmv2-app:3000 {
        header_up Host {host}
        header_up X-Forwarded-Host {host}
        header_up X-Forwarded-Proto https
        header_up -Origin
    }
}
$API_DOMAIN {
    $API_SHIELD
    # Nom unique du conteneur : sur le réseau partagé pmv3key_edge, « kong » désigne
    # aussi le Kong du panneau PMV3 KEY (Docker alternerait entre les deux).
    reverse_proxy pmv2-server-kong-1:8000
}
# Sites supplémentaires hébergés sur ce serveur (ex. PMV3 KEY)
import /etc/caddy/sites/*.caddy
CADDY
fi

cat > "$BASE/kong/kong.yml" <<KONG
_format_version: "2.1"
consumers:
  - username: anon
    keyauth_credentials: [{ key: "$ANON_KEY" }]
  - username: service_role
    keyauth_credentials: [{ key: "$SERVICE_ROLE_KEY" }]
services:
  - name: auth
    url: http://auth:9999/
    routes: [{ name: auth, strip_path: true, paths: [/auth/v1/] }]
    plugins: [{ name: cors }]
  - name: rest
    url: http://rest:3000/
    routes: [{ name: rest, strip_path: true, paths: [/rest/v1/] }]
    plugins: [{ name: cors }, { name: key-auth, config: { hide_credentials: false } }]
  - name: storage
    url: http://storage:5000/
    routes: [{ name: storage, strip_path: true, paths: [/storage/v1/] }]
    plugins: [{ name: cors }]
KONG

cat > "$BASE/docker-compose.yml" <<'COMPOSE'
services:
  db:
    image: supabase/postgres:15.6.1.139
    restart: unless-stopped
    env_file: .env
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      JWT_SECRET: ${JWT_SECRET}
    volumes: [./pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "postgres"]
      interval: 5s
      retries: 30
  auth:
    image: supabase/gotrue:v2.158.1
    restart: unless-stopped
    depends_on: { db: { condition: service_healthy } }
    environment:
      GOTRUE_API_HOST: 0.0.0.0
      GOTRUE_API_PORT: 9999
      API_EXTERNAL_URL: ${API_EXTERNAL_URL}
      GOTRUE_DB_DRIVER: postgres
      GOTRUE_DB_DATABASE_URL: postgres://supabase_auth_admin:${POSTGRES_PASSWORD}@db:5432/postgres
      GOTRUE_SITE_URL: ${SITE_URL}
      GOTRUE_JWT_SECRET: ${JWT_SECRET}
      GOTRUE_JWT_EXP: 3600
      GOTRUE_JWT_DEFAULT_GROUP_NAME: authenticated
      GOTRUE_DISABLE_SIGNUP: "false"
      GOTRUE_EXTERNAL_EMAIL_ENABLED: "true"
  rest:
    image: postgrest/postgrest:v12.2.0
    restart: unless-stopped
    depends_on: { db: { condition: service_healthy } }
    environment:
      PGRST_DB_URI: postgres://authenticator:${POSTGRES_PASSWORD}@db:5432/postgres
      PGRST_DB_SCHEMAS: public,storage
      PGRST_DB_ANON_ROLE: anon
      PGRST_JWT_SECRET: ${JWT_SECRET}
  storage:
    image: supabase/storage-api:v1.11.13
    restart: unless-stopped
    depends_on: { db: { condition: service_healthy }, rest: { condition: service_started } }
    environment:
      ANON_KEY: ${ANON_KEY}
      SERVICE_KEY: ${SERVICE_ROLE_KEY}
      POSTGREST_URL: http://rest:3000
      PGRST_JWT_SECRET: ${JWT_SECRET}
      DATABASE_URL: postgres://supabase_storage_admin:${POSTGRES_PASSWORD}@db:5432/postgres
      FILE_SIZE_LIMIT: 5368709120
      STORAGE_BACKEND: file
      FILE_STORAGE_BACKEND_PATH: /var/lib/storage
      TENANT_ID: stub
      REGION: stub
      GLOBAL_S3_BUCKET: stub
      ENABLE_IMAGE_TRANSFORMATION: "true"
      IMGPROXY_URL: http://imgproxy:5001
    volumes: [./storage:/var/lib/storage]
  imgproxy:
    image: darthsim/imgproxy:v3.8.0
    restart: unless-stopped
    environment:
      IMGPROXY_BIND: ":5001"
      IMGPROXY_LOCAL_FILESYSTEM_ROOT: /
      IMGPROXY_USE_ETAG: "true"
      IMGPROXY_ENABLE_WEBP_DETECTION: "true"
    volumes: [./storage:/var/lib/storage]
  kong:
    image: kong:2.8.1
    restart: unless-stopped
    depends_on: [auth, rest, storage]
    environment:
      KONG_DATABASE: "off"
      KONG_DECLARATIVE_CONFIG: /home/kong/kong.yml
      KONG_PLUGINS: request-transformer,cors,key-auth
      # Transport uniquement : longues listes PostgREST et plafond médias existant.
      KONG_NGINX_HTTP_LARGE_CLIENT_HEADER_BUFFERS: "8 64k"
      KONG_NGINX_HTTP_CLIENT_HEADER_BUFFER_SIZE: "64k"
      KONG_NGINX_PROXY_PROXY_BUFFER_SIZE: "128k"
      KONG_NGINX_PROXY_PROXY_BUFFERS: "4 256k"
      KONG_NGINX_PROXY_PROXY_BUSY_BUFFERS_SIZE: "256k"
      KONG_NGINX_HTTP_PROXY_BUFFER_SIZE: "128k"
      KONG_NGINX_HTTP_PROXY_BUFFERS: "4 256k"
      KONG_NGINX_HTTP_PROXY_BUSY_BUFFERS_SIZE: "256k"
      KONG_NGINX_HTTP_CLIENT_MAX_BODY_SIZE: "5120m"
      KONG_NGINX_PROXY_CLIENT_MAX_BODY_SIZE: "5120m"
      # 2 processus suffisent pour une boutique (défaut : un par processeur, ≈ 600 Mo sur 8 cœurs).
      KONG_NGINX_WORKER_PROCESSES: "2"
    volumes: [./kong/kong.yml:/home/kong/kong.yml:ro]
  pmv2-app:
    build: { context: ./app-source, dockerfile: Dockerfile.pmv2 }
    restart: unless-stopped
    env_file: .env
    depends_on: [kong]
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./caddy/Caddyfile:/etc/caddy/Caddyfile:ro
      - ./caddy/sites:/etc/caddy/sites:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on: [pmv2-app, kong]
    networks: [default, pmv3key_edge]
volumes:
  caddy_data:
  caddy_config:
networks:
  pmv3key_edge:
    external: true
    name: pmv3key_edge
COMPOSE
if [ -n "$SHOP_ID" ]; then
  python3 - "$BASE/docker-compose.yml" "$PROJECT" "$EDGE_NET" <<'PMV3PY'
import sys
path, project, net = sys.argv[1:]
text = open(path).read()
head, sep, _ = text.partition("\n  caddy:\n")
assert sep, "service caddy introuvable"
head += "\n"
for old in ("    volumes: [./kong/kong.yml:/home/kong/kong.yml:ro]\n", "    depends_on: [kong]\n"):
    assert head.count(old) == 1, old
    head = head.replace(old, old + "    networks: [default, edge]\n")
open(path, "w").write(f"name: {project}\n" + head.rstrip("\n") + f"\nnetworks:\n  edge:\n    external: true\n    name: {net}\n")
PMV3PY
  (cd "$BASE" && docker compose config -q) || { echo "ÉCHEC : docker-compose.yml de la boutique invalide."; exit 1; }
fi

echo "==> 5/9 Démarrage de la base"
cd "$BASE"
# Une base laissée par un essai qui n'est jamais allé au bout ne contient aucune donnée
# réelle (la boutique n'a jamais démarré) : on repart d'une base propre pour éviter
# les tables à moitié créées. Une installation terminée (.install-complete) n'est jamais effacée.
# Si le journal des migrations n'est pas vide, on reprend au lieu d'effacer.
if [ ! -f "$BASE/.install-complete" ] && [ ! -s "$BASE/migrations.journal" ] && [ -n "$(ls -A "$BASE/pgdata" 2>/dev/null)" ]; then
  echo "  Essai précédent inachevé détecté : remise à zéro de la base de ce serveur."
  docker compose down --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$BASE/pgdata" "$BASE/storage"
  mkdir -p "$BASE/pgdata" "$BASE/storage"
fi
# Nouvelle boutique = base créée ici même (pgdata vide), jamais déduite d'un catalogue vide.
if [ ! -f "$BASE/.install-complete" ] && [ -z "$(ls -A "$BASE/pgdata" 2>/dev/null)" ]; then
  date -u +%FT%TZ > "$BASE/.fresh-install"; rm -rf "$BASE/initial-settings"
fi
docker compose up -d db
# Connexion locale TCP dans le conteneur (127.0.0.1 = trust dans l'image supabase/postgres) :
# aucune invite de mot de passe, même si /opt/pmv2-server/pgdata vient d'une installation précédente.
PSQL() { docker compose exec -T -e PGPASSWORD="$POSTGRES_PASSWORD" db psql -h 127.0.0.1 -U supabase_admin -d postgres -w -v ON_ERROR_STOP=1 "$@"; }
# Attendre le vrai serveur (le serveur d'initialisation n'écoute pas en TCP).
tries=0
until PSQL -tAc 'select 1' >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -ge 90 ]; then
    echo "ÉCHEC : la base ne répond pas après 3 minutes."
    docker compose logs --tail 40 db || true
    exit 1
  fi
  sleep 2
done

echo "==> Pré-vol (avant toute migration)"
PF_FAIL=0
pf_ok() { echo "  OK  $1"; }
pf_ko() { echo "  ÉCHEC  $1"; PF_FAIL=1; }
PGV=$(PSQL -tAc "SHOW server_version_num" </dev/null | tr -d '[:space:]')
if [ -n "$PGV" ] && [ "$PGV" -ge 150000 ]; then pf_ok "PostgreSQL $(PSQL -tAc "SHOW server_version" </dev/null | tr -d '[:space:]')"; else pf_ko "PostgreSQL 15 ou plus requis (trouvé : ${PGV:-inconnu})"; fi
for e in pg_cron pg_net; do
  if [ "$(PSQL -tAc "SELECT count(*) FROM pg_available_extensions WHERE name = '$e'" </dev/null | tr -d '[:space:]')" = "1" ]; then pf_ok "Module $e disponible"; else pf_ko "Module $e indisponible dans l'image de base"; fi
done
FREE_GB=$(df -BG --output=avail "$BASE" | tail -n 1 | tr -dc '0-9')
if [ "${FREE_GB:-0}" -ge 2 ]; then pf_ok "Espace disque libre : ${FREE_GB} Go"; else pf_ko "Espace disque insuffisant : ${FREE_GB:-0} Go libres (2 Go minimum)"; fi
if [ -f "$BASE/secrets/github_token" ]; then
  if ! grep -q '^github_pat_' "$BASE/secrets/github_token"; then pf_ko "Jeton GitHub : un jeton fine-grained (github_pat_…) est requis"
  else
    PF_HDR=$(mktemp); chmod 600 "$PF_HDR"
    printf 'Authorization: Bearer %s\n' "$(cat "$BASE/secrets/github_token")" > "$PF_HDR"
    PF_REPO=$(printf '%s' "$GIT_URL" | sed -E 's#^https://github.com/##; s#\.git/?$##; s#/$##')
    PF_CODE=$(curl -s -o /dev/null -w '%{http_code}' -H @"$PF_HDR" -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$PF_REPO" || echo 000)
    rm -f "$PF_HDR"
    case "$PF_CODE" in
      200) pf_ok "Jeton GitHub fine-grained valide" ;;
      401) pf_ko "Jeton GitHub expiré ou révoqué" ;;
      *) pf_ko "Jeton GitHub sans accès au dépôt (code $PF_CODE)" ;;
    esac
  fi
else
  pf_ok "Dépôt public (aucun jeton GitHub)"
fi
if [ "$(printf '%s\n%s\n' "$MIN_KIT" "$REPO_KIT" | sort -V | head -n 1)" = "$MIN_KIT" ]; then pf_ok "Kit du dépôt $REPO_KIT (minimum $MIN_KIT)"; else pf_ko "Kit du dépôt $REPO_KIT inférieur à $MIN_KIT"; fi
if [ -n "$LICENSE_WEBHOOK_SECRET" ]; then pf_ok "Secret du pont signé présent"; else pf_ko "LICENSE_WEBHOOK_SECRET vide : le pont signé ne peut pas vérifier l'installation"; fi
if [ "$PF_FAIL" != "0" ]; then echo "ÉCHEC : pré-vol refusé, aucune migration n'a été lancée. Corrigez le(s) point(s) ci-dessus puis relancez."; exit 1; fi

echo "==> 6/9 Rôles"
PSQL <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticator') THEN CREATE ROLE authenticator LOGIN NOINHERIT; END IF;
END \$\$;
ALTER ROLE authenticator WITH PASSWORD '$POSTGRES_PASSWORD';
DO \$\$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['supabase_admin','postgres','supabase_auth_admin','supabase_storage_admin'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('ALTER ROLE %I WITH PASSWORD %L', r, '$POSTGRES_PASSWORD'); END IF;
  END LOOP;
END \$\$;
GRANT anon, authenticated, service_role TO authenticator;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
SQL

# Extensions utilisées par la boutique : vérifiées dès maintenant pour un message clair.
MISSING_EXT=$(PSQL -tAc "SELECT string_agg(e, ', ') FROM unnest(ARRAY['pg_cron','pg_net','pgcrypto','uuid-ossp']) e WHERE NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = e)" | tr -d '[:space:]')
if [ -n "$MISSING_EXT" ]; then echo "ÉCHEC : extensions absentes de l'image de base : $MISSING_EXT"; exit 1; fi
PSQL <<'SQL'
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN CREATE PUBLICATION supabase_realtime; END IF;
END $$;
SQL

echo "==> 6b/9 Services Auth et Storage (création de leurs tables)"
# Les migrations de la boutique utilisent auth.users et storage.buckets : ces tables
# sont créées par les services eux-mêmes au démarrage, il faut donc les lancer avant.
docker compose up -d auth rest storage
tries=0
until [ "$(PSQL -tAc "select (to_regclass('auth.users') is not null and exists (select 1 from information_schema.columns where table_schema='storage' and table_name='buckets' and column_name='public'))::int" 2>/dev/null | tr -d '[:space:]')" = "1" ]; do
  tries=$((tries + 1))
  if [ "$tries" -ge 90 ]; then
    echo "ÉCHEC : Auth/Storage n'ont pas préparé leurs tables après 3 minutes."
    docker compose logs --tail 30 auth storage || true
    exit 1
  fi
  sleep 2
done
echo "  Tables auth et storage prêtes."

echo "==> 7/9 Migrations de la boutique et fichiers du kit (ordre réel du dépôt)"
# Un seul passage dans l'ordre historique de la boutique : anciennes migrations par date,
# puis drizzle/migrations dans l'ordre de son journal. Les fichiers du kit sont exécutés
# à leur place (un fichier de la boutique peut dépendre d'un fichier du kit plus ancien).
KIT_FILES=(
  '0011_kit_auto_bootstrap_4946.sql'
  '0000_backup_schema_catchup_4880.sql'
  '0001_backup_durable_queue_4890.sql'
  '0002_create_contact_cart_requests.sql'
  '0003_contact_cart_requests_idempotent_4911.sql'
  '0004_contact_cart_requests_install_4913.sql'
  '0006_kit_table_stats_4930.sql'
  '0010_kit_public_policies_reconcile_4944.sql'
  '0012_pmv2_blacklist_sync_4960.sql'
  '0013_pmv2_chat_ban_sync_4970.sql'
  '0014_bot_captcha_once_cleanup_4971.sql'
  '0015_captcha_miniapp_puzzle_4980.sql'
  '0016_captcha_challenge_shapes.sql'
  '0017_telegram_miniapp_settings_4983.sql'
  '0018_sessions_device_v2_4990.sql'
  '0019_kit_schema_registry_unique_4994.sql'
  '0022_telegram_star_donations_41020.sql'
  '0023_pwa_telegram_homescreen_41030.sql'
  '0029_media_cache_immutable.sql'
  '0030_product_media_cache_immutable.sql'
  '0031_telegram_announcements_bot.sql'
  '0032_welcome_announcements_support.sql'
  '0033_welcome_reception_captcha_ann_support.sql'
  '0034_group_welcome_status_dedupe.sql'
  '0036_migration.sql'
  '0037_cron_task_optimisations.sql'
  '0038_compact_automation_logs.sql'
)
# La liste à jour vient du manifeste du dépôt installé ; celle ci-dessus ne sert qu'en secours.
KIT_MANIFEST="$SRC/src/lib/kit-schema-manifest.json"
if [ -f "$KIT_MANIFEST" ] && jq -e '.installable | length > 0' "$KIT_MANIFEST" >/dev/null 2>&1; then
  mapfile -t KIT_FILES < <(jq -r '.installable[]' "$KIT_MANIFEST")
fi
# Nom du kit correspondant à un fichier du dépôt (nom exact, ou même nom suivi d'un suffixe _NNNN).
kit_name_for() {
  local b="$1" k
  for k in "${KIT_FILES[@]}"; do
    if [ "$b" = "$k" ] || [[ "$b" == "${k%.sql}_"*.sql ]]; then printf '%s' "$k"; return 0; fi
  done
  return 1
}
# Instructions refusées dans une transaction : ces fichiers sont exécutés hors transaction.
needs_no_tx() { grep -qiE '(^|[^a-z_])CONCURRENTLY([^a-z_]|$)|^[[:space:]]*VACUUM([^a-z_]|$)|ADD[[:space:]]+VALUE' "$1"; }
show_sql_error() {
  local f="$1" out="$2" l from
  l=$(grep -oE 'psql:<stdin>:[0-9]+' "$out" | head -n 1 | cut -d: -f3 || true)
  if [ -n "$l" ]; then
    from=$(( l > 3 ? l - 3 : 1 ))
    echo "  Ligne $l du fichier :"
    sed -n "${from},$((l + 3))p" "$f" | cut -c1-160 | sed 's/^/    | /'
  fi
}
# Exécute un fichier SQL : une seule transaction (sauf exception ci-dessus), mode « restauration »
# (les lignes d'exemple qui visent des données jamais migrées ne bloquent pas).
run_sql_file() {
  local f="$1" out rc
  local tx=(-1)
  if needs_no_tx "$f"; then tx=(); echo "     (exécuté hors transaction : instruction non transactionnelle détectée)"; fi
  out=$(mktemp)
  set +e
  local purge=()
  # Installation neuve : les lignes d'exemple insérées par ce fichier dans les tables de contenu
  # sont retirées DANS la même transaction (jamais validées). Aucune ligne préexistante n'est visée.
  if [ "$PURGE_DEMO" = "1" ] && [ "${#tx[@]}" -gt 0 ]; then purge=(-c "$DEMO_PURGE_SQL"); fi
  PSQL "${tx[@]}" -c "SET session_replication_role = replica" -f - "${purge[@]}" < "$f" > "$out" 2>&1
  rc=$?
  set -e
  if [ "$rc" -ne 0 ]; then
    grep -E '(ERROR|FATAL|DETAIL|HINT|CONTEXT|LINE [0-9]+):' "$out" | head -n 12 | sed 's/^/     /' || true
    show_sql_error "$f" "$out"
  fi
  rm -f "$out"
  return "$rc"
}
# Aucun import de contenu : ces tables doivent rester vides sur une installation neuve.
PURGE_DEMO=0
[ -f "$BASE/.install-complete" ] || PURGE_DEMO=1
DEMO_PURGE_SQL=$(cat <<'PURGE'
DO $pmv2$ DECLARE t text; n bigint; BEGIN
  FOREACH t IN ARRAY ARRAY['blog_posts','blog_categories','faq_items','subcategories','farms','categories'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I WHERE xmin::text = (txid_current() %% 4294967296)::text', t);
      GET DIAGNOSTICS n = ROW_COUNT;
      IF n > 0 THEN RAISE NOTICE 'pmv2: % ligne(s) d''exemple non importée(s) dans %', n, t; END IF;
    END IF;
  END LOOP;
END $pmv2$;
PURGE
)
list_sql() { [ -d "$1" ] && find "$1" -maxdepth 1 -type f -name '*.sql' | sort; return 0; }
# Neutralisation des lignes orphelines (copie locale du VPS uniquement, jamais le dépôt source).

command -v python3 >/dev/null 2>&1 || $APT install python3
if [ -d "$SRC/supabase/migrations" ]; then
  echo "  Contrôle des fichiers entièrement commentés…"
  NEUTRALISES=$(PMV2_MIG_DIR="$SRC/supabase/migrations" python3 - <<'PYEOF'
import os, re
d = os.environ['PMV2_MIG_DIR']
for f in sorted(os.listdir(d)):
    if not f.endswith('.sql'):
        continue
    p = os.path.join(d, f)
    lines = open(p, encoding='utf-8').read().splitlines()
    code = [l for l in lines if l.strip()]
    if not code:
        continue
    non_comment = [l for l in code if not l.lstrip().startswith('--')]
    if non_comment and all(re.fullmatch(r'[);,\s]*', l) for l in non_comment):
        fixed = [('-- ' + l) if (l.strip() and not l.lstrip().startswith('--')) else l for l in lines]
        open(p, 'w', encoding='utf-8').write('\n'.join(fixed) + '\n')
        print(f)
PYEOF
)
  if [ -n "$NEUTRALISES" ]; then
    echo "$NEUTRALISES" | sed 's/^/  neutralisé : /'
  else
    echo "  Aucun fichier à neutraliser."
  fi
fi
ORDER_FILE=$(mktemp)
{
  list_sql "$SRC/drizzle/base"
  list_sql "$SRC/supabase/migrations"
  D="$SRC/drizzle/migrations"
  if [ -d "$D" ]; then
    J="$D/meta/_journal.json"
    if [ -f "$J" ] && jq -e '.entries | type == "array"' "$J" >/dev/null 2>&1; then
      jq -r '.entries | sort_by(.idx) | .[].tag' "$J" | while IFS= read -r t; do
        if [ -f "$D/$t.sql" ]; then echo "$D/$t.sql"; fi
      done
      # Fichiers présents mais absents du journal : ajoutés à la fin, par nom.
      list_sql "$D" | while IFS= read -r f; do
        jq -e --arg t "$(basename "$f" .sql)" '.entries | any(.tag == $t)' "$J" >/dev/null || echo "$f"
      done
    else
      list_sql "$D"
    fi
  fi
} | awk -F/ '!seen[$NF]++' > "$ORDER_FILE"
TOTAL=$(wc -l < "$ORDER_FILE" | tr -d '[:space:]')
[ "$TOTAL" -gt 0 ] || { echo "ÉCHEC : aucune migration trouvée dans le dépôt ($SRC)."; exit 1; }
PSQL -qc "CREATE TABLE IF NOT EXISTS public._pmv2_shop_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());" </dev/null
# Registre réservé au serveur : jamais lisible ni modifiable par l'API publique.
PSQL -qc "REVOKE ALL ON public._pmv2_shop_migrations FROM PUBLIC, anon, authenticated; GRANT ALL ON public._pmv2_shop_migrations TO service_role; ALTER TABLE public._pmv2_shop_migrations ENABLE ROW LEVEL SECURITY;" </dev/null
# Journal sur le VPS : chaque fichier réussi y est noté ; une relance reprend après le dernier réussi.
JOURNAL="$BASE/migrations.journal"
touch "$JOURNAL"; chmod 600 "$JOURNAL"
if [ -s "$JOURNAL" ] && [ "$(PSQL -tAc "SELECT count(*) FROM public._pmv2_shop_migrations" </dev/null | tr -d '[:space:]')" = "0" ]; then
  echo "  Journal ancien sans base correspondante : remis à zéro."; : > "$JOURNAL"
fi
[ -s "$JOURNAL" ] && echo "  Reprise : $(wc -l < "$JOURNAL" | tr -d '[:space:]') fichier(s) déjà réussi(s) d'après le journal."
KIT_DONE_FILE=$(mktemp)
N=0
while IFS= read -r f <&3; do
  N=$((N + 1))
  rel="${f#"$SRC"/}"
  base=$(basename "$f")
  kit=$(kit_name_for "$base" || true)
  tag=""; [ -n "$kit" ] && tag=" [kit]"
  if grep -Fxq "$rel" "$JOURNAL" || [ "$(PSQL -tAc "SELECT 1 FROM public._pmv2_shop_migrations WHERE name = '$rel'" </dev/null | tr -d '[:space:]')" = "1" ]; then
    echo "  = [$N/$TOTAL] $rel$tag (déjà appliquée)"
  else
    echo "  -> [$N/$TOTAL] $rel$tag"
    if ! run_sql_file "$f"; then
      echo "ÉCHEC : $rel — déploiement arrêté ($((N - 1)) / $TOTAL fichiers appliqués ; ce fichier est annulé, relance possible)."
      exit 1
    fi
    PSQL -qc "INSERT INTO public._pmv2_shop_migrations(name) VALUES ('$rel') ON CONFLICT DO NOTHING;" </dev/null
  fi
  grep -Fxq "$rel" "$JOURNAL" || printf '%s\n' "$rel" >> "$JOURNAL"
  if [ -n "$kit" ]; then printf '%s\t%s\n' "$kit" "$f" >> "$KIT_DONE_FILE"; fi
done 3< "$ORDER_FILE"
echo "  $TOTAL / $TOTAL fichiers appliqués."

echo "==> 8/9 Registre du kit PMV2 KEY"
PSQL </dev/null <<'SQL'
CREATE TABLE IF NOT EXISTS public.schema_migrations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), filename text, checksum text, applied_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS filename text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS checksum text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS status text;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' AND column_name='version') THEN
    ALTER TABLE public.schema_migrations ALTER COLUMN version DROP NOT NULL;
  END IF;
END $$;
REVOKE ALL ON public.schema_migrations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.schema_migrations TO service_role;
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  -- Les définitions installées par la boutique elle-même sont conservées telles quelles.
  IF to_regprocedure('public.exec_migration_sql(text)') IS NULL THEN
    EXECUTE $f$CREATE FUNCTION public.exec_migration_sql(p_sql text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $b$ BEGIN EXECUTE p_sql; END; $b$ $f$;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.exec_migration_sql(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exec_migration_sql(text) TO service_role;
SQL
# Un fichier du kit n'est inscrit « applied » qu'après son exécution réussie ci-dessus.
OK=0
while IFS=$'\t' read -r name f <&3; do
  sum=$(sha256sum "$f" | cut -d' ' -f1)
  # Nom attendu par la boutique : « kit_<fichier> » (l'ancien nom sans préfixe est retiré).
  PSQL -q -1 -c "DELETE FROM public.schema_migrations WHERE filename IN ('$name', 'kit_$name');" -c "INSERT INTO public.schema_migrations(filename, checksum, status, applied_at) VALUES ('kit_$name', '$sum', 'applied', now());" </dev/null
  OK=$((OK + 1))
done 3< "$KIT_DONE_FILE"
MISSING_KIT=""
for k in "${KIT_FILES[@]}"; do cut -f1 "$KIT_DONE_FILE" | grep -qxF "$k" || MISSING_KIT="$MISSING_KIT $k"; done
PSQL -c "NOTIFY pgrst, 'reload schema';" </dev/null
echo "  $OK / ${#KIT_FILES[@]} fichiers du kit exécutés et inscrits."
if [ -n "$MISSING_KIT" ]; then
  echo "  Absents du dépôt (non inscrits, à installer depuis le panel PMV2 KEY) :$MISSING_KIT"
fi
rm -f "$ORDER_FILE" "$KIT_DONE_FILE"

echo "==> Vérification du contenu de démonstration"
DEMO_WARN=""
for t in categories subcategories farms faq_items blog_posts blog_categories; do
  if [ "$(PSQL -tAc "SELECT (to_regclass('public.$t') IS NOT NULL)::int" </dev/null | tr -d '[:space:]')" != "1" ]; then
    echo "  $t : table absente"; DEMO_WARN="$DEMO_WARN $t(absente)"; continue
  fi
  n=$(PSQL -tAc "SELECT count(*) FROM public.$t" </dev/null | tr -d '[:space:]')
  echo "  $t : $n"
  [ "$n" = "0" ] || DEMO_WARN="$DEMO_WARN $t($n)"
done
if [ "$PURGE_DEMO" != "1" ]; then
  echo "  Installation existante : le contenu actuel est conservé (aucune suppression)."
  DEMO_WARN=""
fi
echo "==> 9/9 Construction et démarrage"
docker compose build pmv2-app
docker compose up -d
# Kong ne relit pas kong.yml tout seul : on le redémarre pour charger les clés régénérées.
docker compose restart kong >/dev/null 2>&1 || true

umask 077
cat > "$BASE/credentials.txt" <<CRED
PMV2 — identifiants du déploiement ($(date -u +%FT%TZ))
Boutique : https://$SHOP_DOMAIN
API      : https://$API_DOMAIN
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
JWT_SECRET=$JWT_SECRET
ANON_KEY=$ANON_KEY
SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
AES_ENCRYPTION_KEY=$AES_ENCRYPTION_KEY
CRED
chmod 600 "$BASE/credentials.txt" "$BASE/.env"
echo "==> Outils d'administration (commande pmv3, sauvegardes, Claude Code)"
# Versionnés dans le dépôt (scripts/vps-tools) : ils suivent chaque mise à jour du code.
# Facultatifs : un échec ici n'affecte jamais l'installation de la boutique.
if [ -f "$SRC/scripts/vps-tools/install.sh" ]; then
  PMV3_SHOP_ID="$SHOP_ID" INSTALL_CLAUDE_CODE="$INSTALL_CLAUDE_CODE" PMV3_DAILY_BACKUP="$PMV3_DAILY_BACKUP" bash "$SRC/scripts/vps-tools/install.sh" || echo "  Avertissement : outils d'administration non installés."
else
  echo "  Dépôt sans scripts/vps-tools : étape ignorée."
fi
echo "==> Vérification finale par le pont signé"

APP_PORT=3000
bridge_call() {
  local action="$1" params="$2" ts nonce body sig net cid out
  BR_CODE=000; BR_CT=""; BR_BODY=""
  [ -n "$LICENSE_WEBHOOK_SECRET" ] || { BR_BODY='{"ok":false,"error":"LICENSE_WEBHOOK_SECRET absent"}'; BR_CT=application/json; return 0; }
  cid=$(cd "$BASE" && docker compose ps -q pmv2-app 2>/dev/null || true)
  [ -n "$cid" ] || return 0
  net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$cid" | awk '{print $1}')
  if [ -n "$APP_NET" ]; then net="$APP_NET"; fi
  ts=$(date +%s); nonce=$(openssl rand -hex 16)
  body=$(jq -cn --arg a "$action" --argjson p "$params" --arg t "$ts" --arg n "$nonce" '{protocol:1,action:$a,params:$p,timestamp:$t,nonce:$n}')
  sig=$(printf '%s.%s' "$ts" "$body" | LC_ALL=C openssl dgst -sha256 -hmac "$LICENSE_WEBHOOK_SECRET" -hex | sed 's/^.*= //')
  out=$(docker run --rm --network "$net" curlimages/curl:8.10.1 -s -m "${BRIDGE_MAX_TIME:-150}" -X POST \
    -H "Host: $SHOP_DOMAIN" -H 'content-type: application/json' \
    -H "x-license-signature: $sig" -H "x-license-timestamp: $ts" -H "x-license-nonce: $nonce" \
    -w '\n__PMV2__%{http_code} %{content_type}' \
    --data-binary "$body" "http://pmv2-app:$APP_PORT/api/public/panel-bridge" 2>/dev/null || true)
  case "$out" in *__PMV2__*) ;; *) return 0 ;; esac
  local meta="${out##*__PMV2__}"
  BR_BODY="${out%__PMV2__*}"; BR_BODY="${BR_BODY%$'\n'}"
  BR_CODE="${meta%% *}"; BR_CT="${meta#* }"
}
# Réponse JSON réelle (pas une page web Cloudflare ou de démarrage).
br_is_json() {
  case "$BR_CT" in application/json*) ;; *) return 1 ;; esac
  case "$(printf '%s' "$BR_BODY" | head -c 6 | tr 'A-Z' 'a-z')" in "<!"*|"<html"*) return 1 ;; esac
  printf '%s' "$BR_BODY" | jq -e 'type == "object"' >/dev/null 2>&1
}
short() { printf '%s' "$1" | tr '\n\r' '  ' | cut -c1-200; }
br_web_msg() {
  if [ "$BR_CODE" = "000" ]; then echo "Pas de réponse de l'application (conteneur arrêté ou en démarrage)"
  else echo "Le pont a répondu par une page web (code HTTP $BR_CODE), probablement Cloudflare ou l'application pas encore démarrée"; fi
}
# Appel avec reprises si la réponse n'est pas du JSON : 5 nouvelles tentatives (5, 10, 20, 40, 60 s).
bridge_retry() {
  local d
  bridge_call "$1" "$2"
  for d in 5 10 20 40 60; do
    br_is_json && return 0
    echo "  $(br_web_msg) — nouvel essai dans $d s"
    sleep "$d"
    bridge_call "$1" "$2"
  done
  br_is_json
}
br_accepted() { printf '%s' "$BR_BODY" | jq -e '(.ok == true or .success == true)' >/dev/null 2>&1; }
br_error() {
  if ! br_is_json; then short "$(br_web_msg)"; return 0; fi
  short "$(printf '%s' "$BR_BODY" | jq -r '.error // .code // (.data // {} | .error // .code) // (if (.data // .) | .ok == false then "ok=false" else "réponse inattendue" end)' 2>/dev/null)"
}
# Attente de l'application : toutes les 5 s, 180 s maximum, jusqu'à HTTP 200 en JSON.
wait_app() {
  # Délai réel (et non un compteur de tours) : un appel bloqué ne prolonge jamais l'attente au-delà de 180 s.
  local start=$SECONDS t=0
  while [ "$t" -le 180 ]; do
    BRIDGE_MAX_TIME=20 bridge_call kit.install.verify '{}'
    if [ "$BR_CODE" = "200" ] && br_is_json; then return 0; fi
    t=$((SECONDS - start))
    echo "  Démarrage de l'application… ($t s)"
    [ "$t" -le 180 ] && sleep 5
    t=$((SECONDS - start))
  done
  echo "  L'application ne répond pas : vérifiez que l'adresse de l'API (${API_DOMAIN:-voir .env}) pointe bien vers ce serveur."
  return 1
}
GREY=$(printf '\033[90m'); GREEN=$(printf '\033[32m'); RED=$(printf '\033[31m'); ORANGE=$(printf '\033[33m'); RESET=$(printf '\033[0m')
REPORT_FAIL=0
report_ok() { echo "  $GREEN✔ $1$RESET"; }
report_ko() { echo "  $RED✘ $1$RESET"; REPORT_FAIL=1; }
report_warn() { echo "  $ORANGE⚠ $1$RESET"; }
# Compression (kit >= 4.141.0) : UNIQUEMENT dans le serveur web devant la boutique, bloc délimité et idempotent.
PMV2_CMP_TYPES="text/plain text/css application/javascript application/json image/svg+xml application/xml"
caddy_cmp_block() {
  local enc="$1"
  cat <<CMPEOF
# PMV2 compression BEGIN
(pmv2_compression) {
    encode $enc {
        minimum_length 1024
        match {
            header Content-Type text/plain*
            header Content-Type text/css*
            header Content-Type text/html*
            header Content-Type application/javascript*
            header Content-Type application/json*
            header Content-Type image/svg+xml*
            header Content-Type application/xml*
        }
    }
    @pmv2_assets path /assets/*
    header @pmv2_assets {
        Cache-Control "public, max-age=31536000, immutable"
        defer
    }
    @pmv2_pages {
        not path /assets/* /api/* /_build/*
        not path_regexp \.[a-zA-Z0-9]+$
    }
    @pmv2_html path *.html
    header @pmv2_pages {
        Cache-Control "no-cache"
        defer
    }
    header @pmv2_html {
        Cache-Control "no-cache"
        defer
    }
}
# PMV2 compression END
CMPEOF
}
caddy_try() {
  caddy_cmd validate --adapter caddyfile --config /etc/caddy/Caddyfile >"$CADDY_LOG" 2>&1
}
apply_compression() {
  echo "==> Compression (serveur web devant la boutique)"
  local cf sf bak sbak="" tmp enc ok=0
  cf=$(caddy_main_file); sf=$(caddy_site_file)
  if [ -f "$cf" ] && [ -f "$sf" ] && caddy_present; then
    edge_lock
    bak="$cf.pmv2-bak.$(date +%s)"; cp "$cf" "$bak"
    if [ "$sf" != "$cf" ]; then sbak=$(mktemp); cp "$sf" "$sbak"; fi
    for enc in "zstd br gzip" "zstd gzip"; do
      tmp=$(mktemp)
      # Retire l'ancien bloc, réinsère le nouveau en tête (après le bloc d'options global).
      awk '/^# PMV2 compression BEGIN/{skip=1} !skip{print} /^# PMV2 compression END/{skip=0}' "$bak" > "$tmp.base"
      PMV2_BLK="$(caddy_cmp_block "$enc")" awk 'BEGIN{done=0} {print} !done && /^}/ {print ENVIRON["PMV2_BLK"]; done=1}' "$tmp.base" > "$tmp"
      grep -q '^# PMV2 compression BEGIN' "$tmp" || { caddy_cmp_block "$enc"; cat "$tmp.base"; } > "$tmp"
      cat "$tmp" > "$cf"; rm -f "$tmp" "$tmp.base"
      # import une seule fois dans le bloc du site boutique (même fichier, ou fichier du site sur le Caddy commun).
      if ! awk -v d="$SHOP_DOMAIN" '$1==d && $2=="{" {f=1; next} f && /import pmv2_compression/ {found=1} f && /^}/ {f=0} END{exit !found}' "$sf"; then
        awk -v d="$SHOP_DOMAIN" '{print} $1==d && $2=="{" {print "    import pmv2_compression"}' "$sf" > "$sf.pmv2-i" && cat "$sf.pmv2-i" > "$sf"; rm -f "$sf.pmv2-i"
      fi
      if caddy_try; then ok=1; break; fi
    done
    if [ "$ok" = "1" ] && caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
      report_ok "Compression Caddy active (encode $enc), cache /assets immuable, pages no-cache"
      [ "$enc" = "zstd gzip" ] && report_warn "Brotli indisponible dans Caddy : zstd + gzip utilisés"
    else
      cat "$bak" > "$cf"
      if [ -n "$sbak" ]; then cat "$sbak" > "$sf"; fi
      caddy_cmd reload --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
      report_warn "Compression non appliquée : configuration Caddy refusée, ancienne configuration remise ($(short "$(tail -n 3 $CADDY_LOG 2>/dev/null)"))"
    fi
    ls -1t "$cf".pmv2-bak.* 2>/dev/null | tail -n +4 | xargs -r rm -f
    if [ -n "$sbak" ]; then rm -f "$sbak"; fi
    edge_unlock
  elif command -v nginx >/dev/null 2>&1 && [ -d /etc/nginx/conf.d ]; then
    local nf=/etc/nginx/conf.d/pmv2-compression.conf br=""
    if nginx -V 2>&1 | grep -qi brotli || ls /etc/nginx/modules-enabled/*brotli* >/dev/null 2>&1; then
      br="brotli on; brotli_comp_level 5; brotli_min_length 1024; brotli_types $PMV2_CMP_TYPES;"
    fi
    bak=""; [ -f "$nf" ] && { bak=$(mktemp); cp "$nf" "$bak"; }
    cat > "$nf" <<NGXEOF
# PMV2 compression BEGIN
gzip on; gzip_vary on; gzip_proxied any; gzip_comp_level 5; gzip_min_length 1024;
gzip_types $PMV2_CMP_TYPES;
$br
map "\$uri|\$sent_http_content_type" \$pmv2_cache_control {
    default "";
    "~^/assets/" "public, max-age=31536000, immutable";
    "~\|text/html" "no-cache";
}
add_header Cache-Control \$pmv2_cache_control;
# PMV2 compression END
NGXEOF
    if nginx -t >/tmp/pmv2-nginx-t.log 2>&1 && (nginx -s reload || systemctl reload nginx) >/dev/null 2>&1; then
      report_ok "Compression Nginx active (gzip$([ -n "$br" ] && echo " + brotli"))"
    else
      if [ -n "$bak" ]; then cp "$bak" "$nf"; else rm -f "$nf"; fi
      nginx -t >/dev/null 2>&1 && (nginx -s reload || systemctl reload nginx) >/dev/null 2>&1 || true
      report_warn "Compression non appliquée : nginx -t a échoué, ancienne configuration remise"
    fi
    [ -n "$bak" ] && rm -f "$bak"
  else
    echo "  ${GREY}○ Compression ignorée : aucun serveur web reconnu devant la boutique$RESET"
  fi
}
compression_check() {
  local hdr st msg
  hdr=$(curl -s -o /dev/null -D - -m 20 -H "Accept-Encoding: br, gzip" "https://$SHOP_DOMAIN/" 2>/dev/null || true)
  if printf '%s' "$hdr" | grep -qi '^content-encoding:'; then
    report_ok "Compression publique : $(printf '%s' "$hdr" | grep -i '^content-encoding:' | head -n1 | tr -d '\r')"
  else
    report_warn "Compression publique non détectée sur https://$SHOP_DOMAIN/ (avertissement uniquement)"
  fi
  bridge_retry kit.install.verify "$(jq -cn --arg u "https://$SHOP_DOMAIN/" '{site_url:$u}')" || true
  st=""; msg=""
  if br_is_json; then
    st=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .compression.status // empty' 2>/dev/null)
    msg=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .compression.message // empty' 2>/dev/null)
  fi
  case "$st" in
    ok) report_ok "Compression (kit.install.verify) : ok" ;;
    warning) report_warn "Compression (kit.install.verify) : $(short "${msg:-avertissement}")" ;;
    skipped) echo "  ${GREY}○ Compression (kit.install.verify) : ignorée${msg:+ — $(short "$msg")}$RESET" ;;
    *) echo "  ${GREY}○ Compression (kit.install.verify) : statut non renvoyé$RESET" ;;
  esac
}
# BTCPay (kit >= 4.142.0) dans le rapport de kit.install.verify : « Non configuré » en gris, jamais une erreur.
btcpay_verify_line() {
  local st=""
  if br_is_json; then
    st=$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | .btcpay | if type == "object" then (.status // (if .configured == true then "configured" elif .configured == false then "not_configured" else "" end)) else "" end' 2>/dev/null || true)
  fi
  case "$st" in
    configured|ok) report_ok "BTCPay : configuré" ;;
    error|failed) report_warn "BTCPay : vérification en erreur (avertissement uniquement)" ;;
    ""|not_configured|unconfigured|not_installed|disabled) echo "  ${GREY}○ BTCPay : Non configuré$RESET" ;;
    *) echo "  ${GREY}○ BTCPay : $(short "$st")$RESET" ;;
  esac
}
# Ordre : compression → attente de l'application → kit.cron.retarget → kit.install.verify → contrôle public facultatif.
kit_finalize() {
  local pub
  apply_compression
  if wait_app; then report_ok "Application prête (HTTP 200)"
  else report_ko "Application non prête après 180 s (HTTP $BR_CODE) : $(br_error)"; return 0; fi
  bridge_retry kit.cron.retarget '{"confirm":true}' || true
  if br_is_json && br_accepted; then report_ok "Tâches planifiées (kit.cron.retarget, HTTP $BR_CODE)"
  else report_ko "Tâches planifiées (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry kit.install.verify '{}' || true
  if br_is_json && br_accepted && printf '%s' "$BR_BODY" | jq -e '(.data // .) | .ok == true' >/dev/null 2>&1; then
    report_ok "Vérification de l'installation (kit.install.verify : ok=true, HTTP $BR_CODE)"
  else
    report_ko "Vérification de l'installation (HTTP $BR_CODE) : $(br_error)"
    if br_is_json; then short "$(printf '%s' "$BR_BODY" | jq -r '(.data // .) | (.checks // .errors // empty) | tostring' 2>/dev/null)" | sed 's/^/     /'; fi
  fi
  btcpay_verify_line
  # Redimensionnement d'images (kit >= 4.140.0) : avertissement uniquement, jamais un échec.
  local api img
  api=$(grep -E '^API_DOMAIN=' "$BASE/.env" 2>/dev/null | head -n1 | cut -d= -f2- || true)
  if [ -n "$api" ]; then
    img=$(curl -sk -m 15 -w '\n%{http_code}' --resolve "$api:443:127.0.0.1" "https://$api/storage/v1/render/image/public/pmv2-check/none.png?width=16" 2>/dev/null || true)
    if [ "$(printf '%s' "$img" | tail -n1)" = "404" ] && ! printf '%s' "$img" | grep -qiE 'bucket not found|object not found|NoSuchBucket|NoSuchKey'; then
      report_warn "Redimensionnement d'images absent : images d'origine utilisées"
    else report_ok "Redimensionnement d'images disponible"; fi
  fi
  compression_check
  # Contrôle public facultatif : n'échoue jamais l'installation.
  pub=$(curl -s -o /dev/null -m 15 -w '%{http_code}' "https://$SHOP_DOMAIN/" 2>/dev/null || true)
  case "$pub" in
    521|522|525|526) report_warn "Adresse publique (HTTP $pub) : Cloudflare ne joint pas encore le VPS : vérifiez le DNS, le port 443 et le mode SSL \"Full (strict)\" une fois le certificat Caddy émis" ;;
    2??|3??) report_ok "Adresse publique joignable (HTTP $pub)" ;;
    *) report_warn "Adresse publique non vérifiée (HTTP ${pub:-000}) — contrôle facultatif" ;;
  esac
}


IS_DIR="$BASE/initial-settings"
is_data() { printf '%s' "$BR_BODY" | jq -c '(.data // .)' 2>/dev/null; }
is_ok() { br_is_json && br_accepted && ! printf '%s' "$BR_BODY" | jq -e '((.data // {}) | type == "object" and (.ok == false or (.error // null) != null))' >/dev/null 2>&1; }
is_step() {
  local id="$1" label="$2" action="$3" params="$4"
  if [ -f "$IS_DIR/$id.done" ]; then report_ok "$label (déjà enregistré)"; return 0; fi
  bridge_retry "$action" "$params" || true
  if is_ok; then date -u +%FT%TZ > "$IS_DIR/$id.done"; report_ok "$label (HTTP $BR_CODE)"
  else report_ko "$label (HTTP $BR_CODE) : $(br_error)"; fi
}
# BTCPay (kit >= 4.142.0) : désactivé par défaut sur une nouvelle boutique. Un kit plus ancien n'a pas
# cette action : étape sans objet (grise), jamais une erreur. Une clé ou un webhook existants ne sont pas touchés.
btcpay_unavailable() { [ "$BR_CODE" = "404" ] || printf '%s' "$BR_BODY" | grep -qiE 'unknown.?action|action inconnue|unsupported|not.?found'; }
btcpay_initial() {
  if [ -f "$IS_DIR/btcpay.done" ]; then report_ok "BTCPay désactivé (déjà enregistré)"; return 0; fi
  bridge_retry btcpay.settings.get '{}' || true
  if ! is_ok; then
    if btcpay_unavailable; then echo "  ${GREY}○ BTCPay : absent de ce kit (étape ignorée)$RESET"
    else report_ko "BTCPay : lecture des réglages (HTTP $BR_CODE) : $(br_error)"; fi
    return 0
  fi
  if [ "$(is_data | jq -r '.enabled // false')" = "false" ]; then
    date -u +%FT%TZ > "$IS_DIR/btcpay.done"; report_ok "BTCPay désactivé (valeur par défaut)"; return 0
  fi
  bridge_retry btcpay.settings.save '{"enabled":false}' || true
  if is_ok; then date -u +%FT%TZ > "$IS_DIR/btcpay.done"; report_ok "BTCPay désactivé (HTTP $BR_CODE)"
  else report_ko "BTCPay désactivé (HTTP $BR_CODE) : $(br_error)"; fi
}
initial_settings() {
  local c fail=0 codes
  if [ ! -f "$BASE/.fresh-install" ]; then report_warn "Réglages initiaux ignorés : boutique existante (pas une première installation)"; return 0; fi
  if [ -f "$IS_DIR/complete" ]; then report_ok "Réglages initiaux déjà enregistrés"; return 0; fi
  mkdir -p "$IS_DIR"; chmod 700 "$IS_DIR"
  echo "==> Réglages initiaux de la nouvelle boutique"
  is_step site "Accueil Home Page + affichage Grille" site.settings.save '{"home_layout":"home_page","default_view_mode":"grid"}'
  is_step theme "Thème Bulles" theme.set '{"slug":"bubbles"}'
  if [ ! -f "$IS_DIR/payments.done" ]; then
    bridge_retry shop.payments.list '{}' || true
    if is_ok; then
      codes=$(is_data | jq -r '.methods[]?.code // empty')
      for c in $codes; do
        [ "$c" = "btcpay" ] && continue
        # Retirés du kit 4.144.0 : ne jamais les créer/réactiver ni appeler leur mise à jour.
        case "$c" in btc|ltc|eth|ton) continue ;; esac
        if [ -f "$IS_DIR/payment-$c.done" ]; then continue; fi
        bridge_retry shop.payment.update "$(jq -cn --arg c "$c" '{code:$c,is_enabled:false}')" || true
        if is_ok; then date -u +%FT%TZ > "$IS_DIR/payment-$c.done"; report_ok "Paiement $c désactivé"
        else report_ko "Paiement $c (HTTP $BR_CODE) : $(br_error)"; fail=1; fi
      done
      [ "$fail" = "0" ] && date -u +%FT%TZ > "$IS_DIR/payments.done"
    else report_ko "Liste des paiements (HTTP $BR_CODE) : $(br_error)"; fi
  else report_ok "Modes de paiement désactivés (déjà enregistré)"; fi
  btcpay_initial
  is_step paypal "PayPal Friends & Family désactivé" shop.paypal_ff.update '{"is_active":false}'
  is_step meetup "Ticket de vérification MEET-UP désactivé" shop.contacts.ticket_set '{"enabled":false}'

  echo "  Relecture des réglages initiaux"
  local before=$REPORT_FAIL; REPORT_FAIL=0
  bridge_retry theme.list '{}' || true
  if is_ok && is_data | jq -e '((.active // .active_slug // (.active_theme // {}).slug // "") | tostring) == "bubbles"' >/dev/null 2>&1; then report_ok "Thème actif : bubbles"
  else report_ko "Thème actif différent de bubbles (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry site.settings.get '{}' || true
  if is_ok && is_data | jq -e '.settings.home_layout == "home_page" and .settings.default_view_mode == "grid"' >/dev/null 2>&1; then report_ok "Accueil home_page, affichage grid"
  else report_ko "Réglages du site non conformes (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry shop.payments.list '{}' || true
  if is_ok && is_data | jq -e '(.methods // []) | any(.code == "btcpay") and all(.code != "btc" and .code != "ltc" and .code != "eth" and .code != "ton") and (map(select(.code != "btcpay")) | all(.is_enabled == false))' >/dev/null 2>&1; then report_ok "v2 PAY présent, cryptos directes absentes et autres modes désactivés"
  else report_ko "Un mode de paiement reste actif (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry btcpay.settings.get '{}' || true
  if is_ok; then
    if is_data | jq -e '.enabled == false' >/dev/null 2>&1; then report_ok "BTCPay désactivé"
    else report_ko "BTCPay encore actif"; fi
  elif btcpay_unavailable; then echo "  ${GREY}○ BTCPay : absent de ce kit$RESET"
  else report_ko "BTCPay : relecture impossible (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry shop.paypal_ff.get '{}' || true
  if is_ok && is_data | jq -e '.settings.is_active == false' >/dev/null 2>&1; then report_ok "PayPal Friends & Family inactif"
  else report_ko "PayPal Friends & Family encore actif (HTTP $BR_CODE) : $(br_error)"; fi
  bridge_retry shop.contacts.ticket_get '{}' || true
  if is_ok && is_data | jq -e '.enabled == false' >/dev/null 2>&1; then report_ok "Ticket MEET-UP désactivé"
  else report_ko "Ticket MEET-UP encore actif (HTTP $BR_CODE) : $(br_error)"; fi
  if [ "$REPORT_FAIL" = "0" ]; then
    date -u +%FT%TZ > "$IS_DIR/complete"; report_ok "Réglages initiaux enregistrés"
  else
    report_ko "Réglages initiaux incomplets — relancez : $RERUN --initial-settings-only"
  fi
  [ "$before" = "1" ] && REPORT_FAIL=1
  return 0
}

kit_finalize
[ "$REPORT_FAIL" = "0" ] && initial_settings
if [ -n "$DEMO_WARN" ]; then report_ko "Base non vide :$DEMO_WARN"; else report_ok "Base vide (categories, subcategories, farms, faq_items, blog_posts, blog_categories)"; fi
echo
if [ "$REPORT_FAIL" = "0" ]; then
  touch "$BASE/.install-complete"
  echo "${GREEN}=== INSTALLATION RÉUSSIE ===${RESET}"
else
  echo "${RED}=== INSTALLATION NON VALIDÉE ===${RESET} (voir les points en rouge ; relancez le même script après correction)"
  echo "Pour un contenu inattendu : « Nettoyer le contenu de démonstration » dans le panel PMV2 KEY."
fi
echo "Identifiants : $BASE/credentials.txt — vérifiez ensuite le schéma depuis le panel PMV2 KEY."
command -v pmv3 >/dev/null && echo "Administration : pmv3 help — diagnostic : pmv3 doctor — mise à jour : pmv3 update — assistant IA : pmv3 claude"
[ "$REPORT_FAIL" = "0" ] || exit 1
