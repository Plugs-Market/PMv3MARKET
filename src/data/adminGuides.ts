import {
  Rocket,
  Store,
  Palette,
  Wallet,
  Bot,
  MessageSquare,
  CloudUpload,
  RefreshCw,
  ShieldCheck,
  Megaphone,
  Users,
  Package,
  CreditCard,
  Sparkles,
  LucideIcon,
} from "lucide-react";

export type GuideDifficulty = "Débutant" | "Intermédiaire" | "Avancé";
export type GuidePriority = "Essentiel" | "Recommandé" | "Optionnel";

export type GuideBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; text: string }
  | { type: "list"; items: string[] }
  | { type: "ordered"; items: string[] }
  | { type: "callout"; variant: "info" | "warning" | "success" | "danger"; title?: string; text: string }
  | { type: "path"; label: string }
  | { type: "code"; language?: string; code: string }
  | { type: "checklist"; items: string[] };

export type GuideSection = {
  id: string;
  title: string;
  blocks: GuideBlock[];
};

export type GuideCategory =
  | "demarrage"
  | "boutique"
  | "apparence"
  | "paiements"
  | "bots"
  | "communaute"
  | "maintenance"
  | "securite";

export type Guide = {
  id: string;
  slug: string;
  category: GuideCategory;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  excerpt: string;
  priority: GuidePriority;
  difficulty: GuideDifficulty;
  readingTime: string; // ex "8 min"
  updatedAt: string; // ISO date
  tags: string[];
  prerequisites?: string[];
  outcomes: string[];
  sections: GuideSection[];
  faq?: { q: string; a: string }[];
  relatedSlugs?: string[];
};

export const CATEGORIES: {
  id: GuideCategory;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  { id: "demarrage", label: "Démarrage", description: "Premiers pas après un remix", icon: Rocket },
  { id: "boutique", label: "Boutique", description: "Catalogue, produits, livraison", icon: Store },
  { id: "apparence", label: "Apparence", description: "Thème, branding, contenus publics", icon: Palette },
  { id: "paiements", label: "Paiements", description: "Wallets crypto et méthodes de paiement", icon: Wallet },
  { id: "bots", label: "Bots", description: "Telegram & Discord", icon: Bot },
  { id: "communaute", label: "Communauté", description: "Annonces, autopost, engagement", icon: Megaphone },
  { id: "maintenance", label: "Maintenance", description: "Sauvegardes, sync, mises à jour", icon: RefreshCw },
  { id: "securite", label: "Sécurité", description: "Comptes, rôles, bonnes pratiques", icon: ShieldCheck },
];

export const GUIDES: Guide[] = [
  {
    id: "first-start",
    slug: "premier-demarrage-apres-remix",
    category: "demarrage",
    icon: Rocket,
    title: "Premier démarrage après un remix",
    subtitle: "Les 4 actions à faire avant tout le reste",
    excerpt:
      "Quand tu viens de remixer le projet, ton site est en ligne mais utilise encore les valeurs par défaut. Ce guide sécurise ton compte et prépare ton workspace.",
    priority: "Essentiel",
    difficulty: "Débutant",
    readingTime: "8 min",
    updatedAt: "2026-06-18",
    tags: ["remix", "setup", "workspace"],
    outcomes: [
      "Ton compte admin principal est sécurisé",
      "Tous les connecteurs sont liés à ton workspace",
      "La sauvegarde automatique tourne",
      "Tu peux recevoir les futures mises à jour upstream",
    ],
    sections: [
      {
        id: "secure-admin",
        title: "1. Sécuriser le compte admin principal",
        blocks: [
          {
            type: "paragraph",
            text:
              "Un compte 'plugs market' avec le rôle Admin est créé automatiquement à l'installation. C'est le seul compte avec un accès complet au panel : il faut le verrouiller immédiatement.",
          },
          { type: "heading", text: "Étapes" },
          {
            type: "ordered",
            items: [
              "Connecte-toi avec 'plugs market' et le mot de passe par défaut.",
              "Va dans Profil → Paramètres → Changer le mot de passe.",
              "Choisis un mot de passe long (>16 caractères, unique).",
              "Note la phrase de récupération de 16 mots sur papier ou dans un gestionnaire de mots de passe.",
            ],
          },
          {
            type: "callout",
            variant: "danger",
            title: "La phrase de 16 mots est ta seule clé de secours",
            text:
              "Si tu perds le mot de passe ET la phrase, le compte est définitivement perdu — aucun support ne peut le restaurer. Ne la stocke jamais en clair sur le site lui-même.",
          },
          { type: "path", label: "Profil → Paramètres → Changer le mot de passe" },
        ],
      },
      {
        id: "relink-connectors",
        title: "2. Relier les connecteurs au workspace",
        blocks: [
          {
            type: "paragraph",
            text:
              "Les intégrations externes (Google Drive, Telegram, Discord…) sont liées à un workspace, pas au code. Après un remix elles sont vides et doivent être reconnectées une par une.",
          },
          {
            type: "checklist",
            items: [
              "Google Drive (pour la sauvegarde automatique)",
              "Bot Telegram (token + webhook)",
              "Bot Discord (token + serveur)",
            ],
          },
          {
            type: "callout",
            variant: "info",
            text:
              "Une reconnexion de connecteur n'apparaît pas dans le changelog public — c'est une opération workspace, pas une modification du projet.",
          },
        ],
      },
      {
        id: "backup",
        title: "3. Activer la sauvegarde Google Drive",
        blocks: [
          {
            type: "paragraph",
            text:
              "Une boutique sans sauvegarde est une boutique en sursis. Active immédiatement la sauvegarde automatique vers ton Google Drive personnel.",
          },
          { type: "path", label: "Outils → Sauvegarde automatique" },
          {
            type: "ordered",
            items: [
              "Connecte Google Drive (autorise les scopes drive.file).",
              "Choisis la fréquence quotidienne.",
              "Déclenche une première sauvegarde manuelle pour vérifier.",
              "Ouvre Google Drive 5 minutes plus tard pour confirmer la présence du fichier.",
            ],
          },
        ],
      },
      {
        id: "sync",
        title: "4. Mettre en place la sync GitHub Actions (optionnel mais recommandé)",
        blocks: [
          {
            type: "paragraph",
            text:
              "Si ton projet est lié à un dépôt GitHub, tu peux recevoir automatiquement les évolutions du template d'origine sous forme de Pull Request.",
          },
          { type: "path", label: "Outils → Sync Remix" },
          {
            type: "paragraph",
            text:
              "Copie les fichiers .github/workflows-template-for-remix/* dans ton dépôt, push, et la sync tourne. Voir le guide dédié 'Recevoir les mises à jour du template'.",
          },
        ],
      },
    ],
    faq: [
      {
        q: "Je n'ai pas accès au compte 'plugs market', que faire ?",
        a: "Utilise la phrase de récupération de 16 mots dans l'écran de connexion. Si tu ne l'as plus, le compte est irrécupérable et il faudra repartir d'un remix neuf.",
      },
      {
        q: "Combien de temps prend ce parcours ?",
        a: "Comptez 15 à 20 minutes en suivant les étapes dans l'ordre.",
      },
    ],
    relatedSlugs: [
      "construire-catalogue",
      "sauvegarde-google-drive",
      "securite-bonnes-pratiques",
    ],
  },
  {
    id: "catalog",
    slug: "construire-catalogue",
    category: "boutique",
    icon: Store,
    title: "Construire ton catalogue",
    subtitle: "Menus, catégories, produits et variantes",
    excerpt:
      "Le catalogue est hiérarchique : Menus → Catégories → Produits → Variantes. Crée la structure de haut en bas pour éviter les allers-retours.",
    priority: "Essentiel",
    difficulty: "Débutant",
    readingTime: "12 min",
    updatedAt: "2026-06-18",
    tags: ["boutique", "produits", "variantes"],
    prerequisites: ["Avoir complété le guide 'Premier démarrage'"],
    outcomes: [
      "Une arborescence complète Menus → Catégories → Produits",
      "Au moins une variante par produit avec prix et stock",
      "Les modes de livraison configurés",
    ],
    sections: [
      {
        id: "menus",
        title: "Créer les menus principaux",
        blocks: [
          {
            type: "paragraph",
            text:
              "Les menus sont le premier niveau de navigation. Pense-les comme les grandes familles de ton offre : 'Indoor', 'Outdoor', 'Hash', 'Concentrés'…",
          },
          { type: "path", label: "Boutique → Gérer les menus" },
          {
            type: "callout",
            variant: "info",
            title: "Bonne pratique",
            text:
              "3 à 6 menus maximum. Au-delà, la navigation mobile devient illisible.",
          },
        ],
      },
      {
        id: "categories",
        title: "Ajouter des catégories",
        blocks: [
          {
            type: "paragraph",
            text:
              "À l'intérieur d'un menu, les catégories regroupent des produits similaires (par origine, effet, gamme de prix…).",
          },
          { type: "path", label: "Boutique → Choisir un menu → Catégories" },
        ],
      },
      {
        id: "products",
        title: "Créer les produits",
        blocks: [
          {
            type: "paragraph",
            text:
              "Chaque produit a un nom, une description, une catégorie, et au moins une image. Les images sont compressées côté client puis cachées pour la performance mobile.",
          },
          {
            type: "list",
            items: [
              "Préfère 4 à 8 photos par produit, format carré",
              "Une vidéo courte (<15s) booste fortement la conversion",
              "La description supporte le BBCode pour les emphases et listes",
            ],
          },
        ],
      },
      {
        id: "variants",
        title: "Définir les variantes",
        blocks: [
          {
            type: "paragraph",
            text:
              "Une variante = une déclinaison vendable. Pour un produit pesé, ce sont les grammages (1g, 5g, 10g, 25g…). Chaque variante a son propre prix et son propre stock.",
          },
          { type: "path", label: "Boutique → Produits → un produit → Variantes" },
          {
            type: "callout",
            variant: "warning",
            text:
              "Un produit sans variante n'est pas ajoutable au panier. Crée toujours au moins une déclinaison.",
          },
        ],
      },
      {
        id: "shipping",
        title: "Configurer la livraison",
        blocks: [
          {
            type: "paragraph",
            text:
              "Définis les modes proposés au checkout (Meetup, envoi postal, dépôt…) et les zones desservies. Sans mode actif, le client ne peut pas finaliser.",
          },
          { type: "path", label: "Boutique → Livraison" },
        ],
      },
    ],
    relatedSlugs: ["configurer-paiements-crypto", "personnaliser-apparence"],
  },
  {
    id: "branding",
    slug: "personnaliser-apparence",
    category: "apparence",
    icon: Palette,
    title: "Personnaliser l'apparence du site",
    subtitle: "Identité visuelle, hero, contenus publics",
    excerpt:
      "Adapte le site à ton image avant de communiquer dessus. Tout se gère depuis la section Website du panel admin.",
    priority: "Recommandé",
    difficulty: "Débutant",
    readingTime: "10 min",
    updatedAt: "2026-06-18",
    tags: ["branding", "thème", "seo"],
    outcomes: [
      "Nom, meta description et favicon personnalisés",
      "Palette de couleurs cohérente avec ta marque",
      "Hero banner unique",
      "FAQ et pages légales à jour",
    ],
    sections: [
      {
        id: "meta",
        title: "Nom du site et SEO",
        blocks: [
          {
            type: "paragraph",
            text:
              "Le titre et la meta description sont les premiers éléments vus sur Google et lors des partages réseaux sociaux. Soigne-les.",
          },
          { type: "path", label: "Website → Informations générales" },
          {
            type: "list",
            items: [
              "Titre : <60 caractères, inclut le mot-clé principal",
              "Meta description : <160 caractères, donne envie de cliquer",
              "Favicon : carré, fond transparent ou plein",
            ],
          },
        ],
      },
      {
        id: "theme",
        title: "Thème (couleurs et polices)",
        blocks: [
          {
            type: "paragraph",
            text:
              "Le système de design utilise des tokens sémantiques HSL. Tu peux changer les couleurs primaires/secondaires sans casser l'accessibilité.",
          },
          { type: "path", label: "Website → Thème" },
        ],
      },
      {
        id: "hero",
        title: "Hero banner",
        blocks: [
          {
            type: "paragraph",
            text:
              "Le hero est la première chose vue par un visiteur. Une vidéo courte en boucle (mp4, <3 Mo) crée beaucoup plus d'impact qu'une image fixe.",
          },
          { type: "path", label: "Website → Hero Banner" },
        ],
      },
      {
        id: "legal",
        title: "CGU et Politique de confidentialité",
        blocks: [
          {
            type: "paragraph",
            text:
              "Les pages légales sont pré-remplies à titre indicatif. Tu DOIS les adapter à ton activité réelle (nom commercial, contact, juridiction).",
          },
          { type: "path", label: "Website → Pages légales" },
          {
            type: "callout",
            variant: "danger",
            text:
              "Ne déploie jamais en production avec les CGU par défaut. C'est ta responsabilité juridique.",
          },
        ],
      },
    ],
    relatedSlugs: ["construire-catalogue"],
  },
  {
    id: "payments",
    slug: "configurer-paiements-crypto",
    category: "paiements",
    icon: Wallet,
    title: "Configurer les paiements crypto",
    subtitle: "Wallets BTC, LTC et ETH",
    excerpt:
      "Sans wallet configuré, aucune commande payée ne peut être encaissée. Chaque réseau a sa propre configuration.",
    priority: "Essentiel",
    difficulty: "Intermédiaire",
    readingTime: "10 min",
    updatedAt: "2026-06-18",
    tags: ["crypto", "btc", "ltc", "eth"],
    prerequisites: ["Comprendre la différence entre adresse et xpub"],
    outcomes: [
      "Adresses BTC/LTC/ETH configurées",
      "Méthodes de paiement activées au checkout",
      "Génération d'adresse unique par commande (si xpub)",
    ],
    sections: [
      {
        id: "btc",
        title: "Bitcoin",
        blocks: [
          {
            type: "paragraph",
            text:
              "Renseigne soit une adresse unique (toutes les commandes arrivent au même endroit), soit une xpub (clé publique étendue → une adresse différente par commande, recommandé).",
          },
          { type: "path", label: "Boutique → Wallet BTC" },
        ],
      },
      {
        id: "ltc",
        title: "Litecoin",
        blocks: [
          { type: "paragraph", text: "Même principe que Bitcoin." },
          { type: "path", label: "Boutique → Wallet LTC" },
        ],
      },
      {
        id: "eth",
        title: "Ethereum",
        blocks: [
          {
            type: "paragraph",
            text:
              "Une adresse Ethereum publique unique. Accepte ETH natif et les principaux ERC-20.",
          },
          { type: "path", label: "Boutique → Wallet ETH" },
        ],
      },
      {
        id: "methods",
        title: "Activer les méthodes",
        blocks: [
          {
            type: "paragraph",
            text:
              "Active uniquement les cryptos que tu as configurées. L'ordre choisi est celui présenté au client.",
          },
          { type: "path", label: "Boutique → Méthodes de paiement" },
        ],
      },
    ],
  },
  {
    id: "telegram",
    slug: "mettre-en-place-bot-telegram",
    category: "bots",
    icon: Bot,
    title: "Mettre en place le bot Telegram",
    subtitle: "Notifications, accueil, annonces",
    excerpt:
      "Le bot Telegram notifie les clients, accueille les nouveaux et diffuse des annonces.",
    priority: "Recommandé",
    difficulty: "Intermédiaire",
    readingTime: "9 min",
    updatedAt: "2026-06-18",
    tags: ["telegram", "bot"],
    outcomes: [
      "Bot créé via @BotFather",
      "Webhook automatique configuré",
      "Message d'accueil personnalisé",
      "Notifications admin actives",
    ],
    sections: [
      {
        id: "create",
        title: "Créer le bot",
        blocks: [
          {
            type: "ordered",
            items: [
              "Ouvre Telegram, parle à @BotFather.",
              "Envoie /newbot et suis les instructions.",
              "Récupère le token (format 123456:ABC…).",
            ],
          },
        ],
      },
      {
        id: "config",
        title: "Connecter le bot au panel",
        blocks: [
          { type: "path", label: "Outils → Bot Telegram → Configuration" },
          {
            type: "paragraph",
            text: "Colle le token, sauvegarde. Le webhook se configure automatiquement.",
          },
        ],
      },
      {
        id: "welcome",
        title: "Message d'accueil",
        blocks: [
          { type: "path", label: "Outils → Bot Telegram → Message d'accueil" },
          {
            type: "paragraph",
            text: "Premier message envoyé sur /start. Supporte le Markdown Telegram.",
          },
        ],
      },
      {
        id: "notif",
        title: "Notifications admin",
        blocks: [
          {
            type: "paragraph",
            text:
              "Active les notifs : nouvelle commande, ticket, signalement. Tu les reçois sur ton Telegram personnel.",
          },
          { type: "path", label: "Outils → Bot Telegram → Notifications Bot" },
        ],
      },
    ],
    relatedSlugs: ["communiquer-clients"],
  },
  {
    id: "discord",
    slug: "mettre-en-place-bot-discord",
    category: "bots",
    icon: MessageSquare,
    title: "Mettre en place le bot Discord",
    subtitle: "Communauté, automod, tickets",
    excerpt:
      "Le bot Discord gère la communauté : automod, tickets, annonces, voice hubs, autopost produits.",
    priority: "Optionnel",
    difficulty: "Avancé",
    readingTime: "15 min",
    updatedAt: "2026-06-18",
    tags: ["discord", "bot", "automod"],
    prerequisites: ["Avoir un serveur Discord avec droits administrateur"],
    outcomes: [
      "Bot Discord installé sur ton serveur",
      "Automod actif (mots, invites, liens, mentions, spam)",
      "Panneau de tickets prêt à l'emploi",
    ],
    sections: [
      {
        id: "create",
        title: "Créer l'application Discord",
        blocks: [
          {
            type: "ordered",
            items: [
              "Va sur https://discord.com/developers/applications",
              "New Application → donne un nom",
              "Onglet Bot → Reset Token → copie-le",
              "Active les Privileged Gateway Intents (Server Members + Message Content)",
            ],
          },
        ],
      },
      {
        id: "invite",
        title: "Connecter et inviter",
        blocks: [
          { type: "path", label: "Outils → Bot Discord → Configuration" },
          {
            type: "paragraph",
            text:
              "Colle le token. Un lien d'invitation est généré : ouvre-le et choisis ton serveur.",
          },
        ],
      },
      {
        id: "automod",
        title: "Configurer l'AutoMod",
        blocks: [
          {
            type: "list",
            items: [
              "Mots interdits : liste perso + presets",
              "Anti-invites : bloque les liens discord.gg",
              "Anti-liens : whitelist par domaine",
              "Anti-mentions : limite @everyone et mass-mentions",
              "Anti-spam : seuil de messages/seconde",
            ],
          },
          { type: "path", label: "Outils → Bot Discord → AutoMod" },
        ],
      },
      {
        id: "tickets",
        title: "Panneau de tickets",
        blocks: [
          {
            type: "paragraph",
            text:
              "Personnalise les catégories (Support, Commande, Litige…) puis publie le panneau dans un salon dédié.",
          },
          { type: "path", label: "Outils → Bot Discord → Tickets" },
        ],
      },
    ],
    relatedSlugs: ["communiquer-clients"],
  },
  {
    id: "backup",
    slug: "sauvegarde-google-drive",
    category: "maintenance",
    icon: CloudUpload,
    title: "Sauvegarde automatique sur Google Drive",
    subtitle: "Protéger tes données",
    excerpt:
      "Le système exporte régulièrement la base vers ton Google Drive. En cas de problème, tu restaures.",
    priority: "Essentiel",
    difficulty: "Débutant",
    readingTime: "6 min",
    updatedAt: "2026-06-18",
    tags: ["backup", "google-drive"],
    outcomes: [
      "Sauvegarde quotidienne active",
      "Fichiers visibles dans ton Google Drive",
      "Procédure de restauration connue",
    ],
    sections: [
      {
        id: "connect",
        title: "Connecter Google Drive",
        blocks: [
          { type: "path", label: "Outils → Sauvegarde automatique" },
          {
            type: "paragraph",
            text:
              "Autorise l'accès. Les scopes demandés (drive.file, drive.appdata) sont minimaux : l'app ne peut voir QUE les fichiers qu'elle crée.",
          },
        ],
      },
      {
        id: "frequency",
        title: "Fréquence et déclenchement manuel",
        blocks: [
          {
            type: "paragraph",
            text:
              "Quotidienne recommandée. Tu peux aussi déclencher une sauvegarde à la demande, par exemple avant une opération sensible.",
          },
        ],
      },
      {
        id: "verify",
        title: "Vérifier que ça marche",
        blocks: [
          {
            type: "checklist",
            items: [
              "Déclencher une sauvegarde manuelle",
              "Ouvrir Google Drive et chercher le dossier de l'app",
              "Vérifier que le fichier .json a une taille > 0",
              "Recommencer 24 h plus tard pour confirmer l'automatisme",
            ],
          },
        ],
      },
    ],
    relatedSlugs: ["premier-demarrage-apres-remix"],
  },
  {
    id: "sync",
    slug: "recevoir-mises-a-jour-template",
    category: "maintenance",
    icon: RefreshCw,
    title: "Recevoir les mises à jour du template",
    subtitle: "GitHub Actions, sync upstream",
    excerpt:
      "Récupère automatiquement les évolutions du template d'origine sans perdre tes modifs.",
    priority: "Recommandé",
    difficulty: "Intermédiaire",
    readingTime: "8 min",
    updatedAt: "2026-06-18",
    tags: ["github", "sync", "upstream"],
    prerequisites: ["Projet lié à un dépôt GitHub"],
    outcomes: [
      "Workflow installé dans .github/workflows/",
      "Pull Request automatique à chaque mise à jour upstream",
    ],
    sections: [
      {
        id: "open",
        title: "Ouvrir l'outil",
        blocks: [
          { type: "path", label: "Outils → Sync Remix" },
          {
            type: "paragraph",
            text:
              "L'écran te montre le workflow YAML prêt à copier, plus les instructions pas-à-pas.",
          },
        ],
      },
      {
        id: "install",
        title: "Installer le workflow",
        blocks: [
          {
            type: "ordered",
            items: [
              "Copie les fichiers .github/workflows-template-for-remix/*.yml",
              "Colle-les dans .github/workflows/ de ton dépôt",
              "Commit & push",
            ],
          },
        ],
      },
      {
        id: "review",
        title: "Relire les PR",
        blocks: [
          {
            type: "callout",
            variant: "warning",
            text:
              "Ne merge JAMAIS une PR de sync sans la lire. Une mise à jour upstream peut entrer en conflit avec tes personnalisations.",
          },
        ],
      },
    ],
  },
  {
    id: "security",
    slug: "securite-bonnes-pratiques",
    category: "securite",
    icon: ShieldCheck,
    title: "Sécurité et bonnes pratiques",
    subtitle: "Protéger l'admin et les données",
    excerpt: "Quelques règles simples qui évitent 99 % des problèmes.",
    priority: "Essentiel",
    difficulty: "Débutant",
    readingTime: "7 min",
    updatedAt: "2026-06-18",
    tags: ["sécurité", "admin", "rôles"],
    outcomes: [
      "Compte admin verrouillé",
      "Comptes de démo en lecture seule",
      "Historique préservé via bannissement",
    ],
    sections: [
      {
        id: "seed",
        title: "Ne JAMAIS partager la phrase de 16 mots",
        blocks: [
          {
            type: "callout",
            variant: "danger",
            text:
              "Elle donne un accès complet. Aucun support légitime ne te la demandera. Si quelqu'un insiste : c'est une arnaque.",
          },
        ],
      },
      {
        id: "roles",
        title: "Utiliser les bons grades",
        blocks: [
          {
            type: "paragraph",
            text:
              "Pour montrer le back-office à un partenaire, crée un compte Demo Admin (lecture seule). Ne donne JAMAIS ton compte Admin.",
          },
          { type: "path", label: "Users → Gestion des grades" },
        ],
      },
      {
        id: "ban",
        title: "Bannir plutôt que supprimer",
        blocks: [
          {
            type: "paragraph",
            text:
              "Le bannissement conserve l'historique (commandes, messages, IPs) — précieux en cas de litige. La suppression efface tout.",
          },
          { type: "path", label: "Users → Bannis" },
        ],
      },
      {
        id: "sessions",
        title: "Surveiller les sessions",
        blocks: [
          {
            type: "paragraph",
            text:
              "Vérifie périodiquement les connexions actives de ton compte. Toute session inconnue = révoque + change le mot de passe.",
          },
          { type: "path", label: "Profil → Paramètres → Sessions" },
        ],
      },
    ],
    relatedSlugs: ["premier-demarrage-apres-remix"],
  },
  {
    id: "communication",
    slug: "communiquer-clients",
    category: "communaute",
    icon: Megaphone,
    title: "Communiquer avec les clients",
    subtitle: "Annonces, changelogs, autopost",
    excerpt:
      "Tiens ta communauté informée des nouveautés, produits et changements via Telegram et Discord.",
    priority: "Optionnel",
    difficulty: "Débutant",
    readingTime: "8 min",
    updatedAt: "2026-06-18",
    tags: ["annonces", "autopost", "changelog"],
    prerequisites: [
      "Bot Telegram configuré (pour les annonces Telegram)",
      "Bot Discord configuré (pour les annonces Discord)",
    ],
    outcomes: [
      "Diffusion d'annonces multi-canal",
      "Autopost des nouveaux produits sur Discord",
      "Publication automatique du changelog",
    ],
    sections: [
      {
        id: "tg-annonce",
        title: "Annonces Telegram",
        blocks: [
          { type: "path", label: "Outils → Bot Telegram → Annonces" },
          {
            type: "paragraph",
            text:
              "Diffuse un message à tous les utilisateurs du bot, ou cible un canal/groupe précis.",
          },
        ],
      },
      {
        id: "dc-annonce",
        title: "Annonces Discord",
        blocks: [
          { type: "path", label: "Outils → Bot Discord → Annonces" },
          {
            type: "paragraph",
            text:
              "Programme une annonce avec date/heure, embed personnalisé, mention de rôle.",
          },
        ],
      },
      {
        id: "autopost",
        title: "Autopost produits",
        blocks: [
          {
            type: "paragraph",
            text:
              "Chaque nouveau produit publié déclenche un post Discord avec photo, prix, lien direct.",
          },
          { type: "path", label: "Outils → Bot Discord → Autopost produits" },
        ],
      },
      {
        id: "changelog",
        title: "Publier le changelog",
        blocks: [
          {
            type: "paragraph",
            text:
              "À chaque nouvelle version publiée, le bot Discord peut poster automatiquement les notes de mise à jour dans un salon dédié.",
          },
          { type: "path", label: "Outils → Changelogs" },
        ],
      },
    ],
  },
];

export const findGuideBySlug = (slug: string) =>
  GUIDES.find((g) => g.slug === slug);

export const guidesByCategory = (cat: GuideCategory) =>
  GUIDES.filter((g) => g.category === cat);
