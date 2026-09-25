# Architecture du projet

- Le manifeste `kit-schema-manifest.json` est l'unique source de vérité du kit : `workflow_order` doit correspondre exactement aux migrations `installable`, tandis que les migrations `privileged` servent uniquement à amorcer l'exécuteur.