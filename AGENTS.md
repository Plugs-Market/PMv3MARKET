# Architecture du projet

- Manual technical-log compaction uses the signed bridge action `cron.logs.compact`, never a panel-side database RPC. Why: only the shop may execute its privileged maintenance function.

- Headers stay below native Telegram controls using the shared --app-safe-top token; fixed conversations reserve it themselves, while document pages use the body inset. Why: avoids overlapping system controls and double safe-area spacing on iOS/Android.

- Le manifeste `kit-schema-manifest.json` est l'unique source de vérité du kit : `workflow_order` doit correspondre exactement et dans le même ordre aux migrations `installable`, tandis que les migrations `privileged` servent uniquement à amorcer l'exécuteur.- Chaque version du kit régénère l'empreinte `src/lib/kit-schema-expected.json` et `src/lib/kit-schema-objects.json` (index, règles, fonctions, déclencheurs) (bun scripts/kit-schema-snapshot.ts) : c'est la référence de l'audit/rattrapage additif des remix.
- Les thèmes vitrine vivent dans src/themes/<slug>/ et s'enregistrent dans registry.ts ; ils réutilisent les adresses existantes via ThemePage (aucune route dédiée par thème) — évite de casser SEO et liens.
- Themes never get dedicated routes: previewing a non-default theme uses `?apercu=<slug>` (sessionStorage, see src/themes/preview.ts); there are no per-theme routes at all. Why: avoids duplicating every page per theme and keeps SEO/links stable.
- Storefront defaults and base-theme fallback live separately in src/themes/defaults.ts; VPS first-install persistence uses the existing signed theme.set action, never an update-time theme reset. Why: keeps saved choices, fallback pages and admin styling intact.
- Remix propagation is manual only: notify-remixes.yml runs solely via workflow_dispatch with a required ref, never on tag push. Why: the owner decides every broadcast.
- The receiver sync-from-upstream.yml has no schedule, never syncs without an explicit ref (no "latest tag" fallback), refuses a source older than the installed `.sync/manifest.json` version unless force=true, and the root copy must be byte-identical to `.github/workflows/sync-from-upstream.yml`. Why: a leftover 6 h cron fell back to a stale tag and downgraded every remix.
- Telegram support participants act only through src/lib/telegram-support-participant (membership check first, then the admin support code via the internal actor token with __acting_user_id). Why: one send/media/24h-window code path, no privilege leak.
- Discord Pull In bridge actions that create or resume a job must return immediately; member processing happens only in `pull_start_runner` slices (≤20 s) under an `automation_lease_claim` lock. Why: the panel times out on short actions and the host kills work after the response is abandoned.

- Discord tickets are freed only when Discord answers 404 for their channel (src/lib/discord/ticket-channel-state.ts); any other answer keeps them open. Why: admins delete channels by hand, but uncertain answers must not create duplicate tickets.

- ETH wallets share one derivation/source discovery across Ethereum and Base; exact partial planning is isolated from execution, and wallet bridge replies bypass caching/fingerprints. Why: prevents cross-network balances, accidental full sweeps and recovery-data retention.
- ETH/Base withdrawal preparation uses the batched light JSON-RPC client (chain id checked per batch, hedged second provider) and reads balance lots of five in parallel (≤5 in flight); the ethers provider and seed decryption are only used to sign/broadcast, while estimates use cached public addresses. Why: near-instant estimates without treating unread funds as zero.
- Withdrawal attestations gain trust only after signed-bridge verification via a WeakMap transferred to internal wallet calls; recovery always checks the shop password. Why: serialized browser fields must never authorize money movement or secret export.
- ETH confirmation SQL repairs use a new additive migration with row locks and non-regression guards, not replayed historical files. Why: preserves credit-once behavior during cancellation races and verified late payments.
- Migrations never insert storefront content (categories, farms, FAQ, blog); fresh remixes start empty. Why: remix owners must not inherit demo catalogue/blog.
- Cron jobs created by migrations must never hardcode a shop URL; VPS installs call bridge action `kit.cron.retarget` (confirm:true) then `kit.install.verify`. Why: remixes otherwise send scheduled work to the origin shop.
