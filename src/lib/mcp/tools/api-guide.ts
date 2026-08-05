import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";

// Mode d'emploi complet de l'API MCP, renvoyé à l'agent IA pour qu'il sache
// immédiatement quels outils existent, dans quel ordre les appeler et quelles
// erreurs éviter. Aucun appel réseau : réponse statique et instantanée.

const ACCESS_LEVELS = {
  public: "Lecture du contenu de la boutique. Disponible dès que le connecteur est relié.",
  user: "Utilise la session OAuth 2.1 déjà établie par le connecteur. Rien à configurer.",
  admin:
    "Gestion de la boutique. La session en cours est vérifiée côté serveur ; si elle n'est pas habilitée, l'appel renvoie une erreur 403 explicite. Appelez l'outil normalement, le serveur décide.",
} as const;

const CATALOG = [
  {
    group: "1. Découverte (commencez ici)",
    access: "public",
    tools: [
      { name: "api_guide", purpose: "Ce mode d'emploi : schéma de l'API, niveaux d'accès, recettes d'utilisation." },
      { name: "list_categories", purpose: "Menus et sous-menus publics avec leurs identifiants." },
    ],
  },
  {
    group: "2. Lecture publique",
    access: "public",
    tools: [
      { name: "search_products", purpose: "Recherche produits par mot-clé et/ou category_id." },
      { name: "get_product", purpose: "Détail public d'un produit (prix, déclinaisons, images)." },
      { name: "list_reviews", purpose: "Avis clients publiés." },
      { name: "list_faq", purpose: "Questions/réponses de la FAQ." },
      { name: "list_blog_posts", purpose: "Articles de blog publiés (titre, slug, extrait)." },
      { name: "get_blog_post", purpose: "Contenu complet d'un article via son slug." },
    ],
  },
  {
    group: "3. Admin — produits",
    access: "admin",
    tools: [
      { name: "admin_list_products", purpose: "Produits, y compris inactifs (query, limit)." },
      { name: "admin_get_product", purpose: "Fiche complète d'un produit, y compris ses déclinaisons." },
      { name: "admin_create_product", purpose: "Créer un produit (nom, prix, images, menus, déclinaisons)." },
      { name: "admin_update_product", purpose: "Modifier les champs texte/prix/état d'un produit existant." },
      { name: "admin_delete_product", purpose: "Suppression définitive d'un produit." },
      { name: "admin_upload_image", purpose: "Téléverser une image (base64 ou source_url https) → renvoie une URL publique." },
      { name: "admin_set_product_images", purpose: "Galerie d'un produit : replace / append / remove + image principale." },
      { name: "admin_set_variants", purpose: "Remplacer toutes les déclinaisons (label, price, promo_price)." },
      { name: "admin_set_variant_price", purpose: "Modifier le prix d'une seule déclinaison via son libellé." },
      { name: "admin_list_categories", purpose: "Menus/sous-menus avec identifiants, pour rattacher un produit." },
      { name: "admin_set_product_categories", purpose: "Rattacher un produit à des menus et sous-menus." },
    ],
  },
  {
    group: "4. Admin — utilisateurs",
    access: "admin",
    tools: [
      { name: "admin_list_users", purpose: "Comptes (pseudo, UUID, grades, solde, Telegram lié)." },
      { name: "admin_get_user", purpose: "Profil complet : grades, solde, Discord/Telegram, sessions IP/fingerprint/matériel." },
      { name: "admin_set_user_balance", purpose: "Solde absolu (balance_eur) ou ajustement relatif (delta_eur)." },
      { name: "admin_set_user_grades", purpose: "Remplacer la liste des grades d'un compte." },
      { name: "admin_ban_user", purpose: "Bannir un compte : user_id ou username, reason, duration_hours ou ban_until (permanent si aucune durée). Révoque les sessions." },
      { name: "admin_unban_user", purpose: "Lever le bannissement d'un compte (user_id ou username)." },
      { name: "admin_list_banned_users", purpose: "Lister les comptes bannis avec raison, date et fin de ban." },
    ],
  },
  {
    group: "5. Admin — passerelle panel complet",
    access: "admin",
    tools: [
      { name: "admin_list_functions", purpose: "Liste les modules du panel appelables avec admin_call." },
      {
        name: "admin_call",
        purpose:
          "Exécute n'importe quelle action du panel admin : { function: 'admin-shop', payload: { action: '...', ... } }. Mêmes pouvoirs que le panel web.",
      },
    ],
  },
];

const RECIPES = [
  {
    goal: "Changer la photo d'un produit existant",
    steps: [
      "admin_list_products { query: '<nom>' } → récupérer product_id",
      "admin_upload_image { source_url: 'https://…' } OU { image_base64: '…', file_name: 'photo.png' } → récupérer url",
      "admin_set_product_images { product_id, image_urls: [url], mode: 'replace', primary_image_url: url }",
    ],
  },
  {
    goal: "Créer un produit complet",
    steps: [
      "admin_list_categories → identifiants de menus",
      "admin_upload_image → URL(s) d'images",
      "admin_create_product { name, description, price, image_urls, category_ids, variants }",
    ],
  },
  {
    goal: "Changer les tarifs",
    steps: [
      "admin_get_product { product_id } → lire les déclinaisons existantes",
      "admin_set_variants pour tout remplacer, ou admin_set_variant_price pour un seul libellé",
    ],
  },
  {
    goal: "Créditer un utilisateur",
    steps: [
      "admin_list_users { query: '<pseudo>' } → user_id",
      "admin_set_user_balance { user_id, delta_eur: 25 }",
    ],
  },
  {
    goal: "Toute autre action du panel (commandes, tickets, blog, pages, médias, reseller, Telegram, Discord, wallets, stats, thèmes)",
    steps: [
      "admin_list_functions → nom du module",
      "admin_call { function: '<module>', payload: { action: '<action>', … } }",
      "Si l'action est inconnue, la réponse liste les actions disponibles : relire et réessayer.",
    ],
  },
];

const RULES = [
  "Les prix sont exprimés en euros (nombre décimal).",
  "Les identifiants (product_id, user_id, category_id) sont des UUID : ne jamais les inventer, toujours les obtenir via un outil de liste.",
  "Une erreur 401 signifie que la session OAuth est absente ou expirée : demandez à l'utilisateur de reconnecter le connecteur.",
  "Une erreur 403 signifie que le compte connecté n'est pas autorisé comme administrateur MCP.",
  "Une erreur 429 signifie que la limite de 120 actions par minute est atteinte : patienter.",
  "Les outils marqués destructifs (suppression produit, grades, solde, admin_call) doivent être confirmés avec l'utilisateur avant exécution.",
  "Chaque action admin est journalisée avec le compte, l'action et l'adresse IP.",
];

export default defineTool({
  name: "api_guide",
  title: "Mode d'emploi de l'API MCP",
  description:
    "À APPELER EN PREMIER. Renvoie le schéma complet de l'API MCP de la boutique : liste des outils par catégorie, niveaux d'accès (public / OAuth utilisateur / OAuth admin), recettes pas-à-pas (modifier une image produit, créer un produit, changer les tarifs, créditer un utilisateur, piloter le panel admin) et règles d'erreur. Aucun paramètre requis.",
  inputSchema: {
    topic: z
      .string()
      .optional()
      .describe("Optionnel : mot-clé pour filtrer les recettes et les outils renvoyés, ex. 'image', 'utilisateur', 'tarif'."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: ({ topic }) => {
    const needle = topic?.trim().toLowerCase();
    const match = (text: string) => !needle || text.toLowerCase().includes(needle);

    const catalog = needle
      ? CATALOG.map((g) => ({ ...g, tools: g.tools.filter((t) => match(t.name) || match(t.purpose)) })).filter(
          (g) => g.tools.length > 0,
        )
      : CATALOG;
    const recipes = needle
      ? RECIPES.filter((r) => match(r.goal) || r.steps.some(match))
      : RECIPES;

    const payload = {
      server: "plugs market v2 — API MCP de la boutique",
      how_to_start:
        "1) Appelez api_guide. 2) Utilisez les outils de lecture pour identifier les ressources et récupérer leurs identifiants. 3) N'appelez un outil admin_* qu'avec un identifiant obtenu à l'étape 2. 4) Pour toute action absente du catalogue, utilisez admin_list_functions puis admin_call.",
      access_levels: ACCESS_LEVELS,
      tools: catalog.length ? catalog : CATALOG,
      recipes: recipes.length ? recipes : RECIPES,
      rules: RULES,
    };

    return {
      content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload as unknown as Record<string, unknown>,
    };
  },
});
