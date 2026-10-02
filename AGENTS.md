# Architecture du projet

- Le manifeste `kit-schema-manifest.json` est l'unique source de vérité du kit : `workflow_order` doit correspondre exactement et dans le même ordre aux migrations `installable`, tandis que les migrations `privileged` servent uniquement à amorcer l'exécuteur.- Chaque version du kit régénère l'empreinte `src/lib/kit-schema-expected.json` et `src/lib/kit-schema-objects.json` (index, règles, fonctions, déclencheurs) (bun scripts/kit-schema-snapshot.ts) : c'est la référence de l'audit/rattrapage additif des remix.
- Les thèmes vitrine vivent dans src/themes/<slug>/ et s'enregistrent dans registry.ts ; ils réutilisent les adresses existantes via ThemePage (aucune route dédiée par thème) — évite de casser SEO et liens.
- Themes never get dedicated routes: previewing a non-default theme uses `?apercu=<slug>` (sessionStorage, see src/themes/preview.ts); there are no per-theme routes at all. Why: avoids duplicating every page per theme and keeps SEO/links stable.
- Remix propagation is manual only: notify-remixes.yml runs solely via workflow_dispatch with a required ref, never on tag push. Why: the owner decides every broadcast.
