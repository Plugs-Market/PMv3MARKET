# Architecture du projet

- Le manifeste `kit-schema-manifest.json` est l'unique source de vérité du kit : `workflow_order` doit correspondre exactement et dans le même ordre aux migrations `installable`, tandis que les migrations `privileged` servent uniquement à amorcer l'exécuteur.- Chaque version du kit régénère l'empreinte `src/lib/kit-schema-expected.json` (bun scripts/kit-schema-snapshot.ts) : c'est la référence de l'audit/rattrapage additif des remix.
