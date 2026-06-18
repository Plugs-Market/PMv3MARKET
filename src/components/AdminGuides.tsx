import { useState } from "react";
import {
  ArrowLeft,
  BookOpen,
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
  LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

interface AdminGuidesProps {
  onBack: () => void;
}

type GuideStep = {
  title: string;
  description: string;
  path?: string; // ex: "Outils → Bot Telegram → Configuration"
  tips?: string[];
};

type Guide = {
  id: string;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  badge?: "Essentiel" | "Recommandé" | "Optionnel";
  intro: string;
  steps: GuideStep[];
};

const GUIDES: Guide[] = [
  {
    id: "first-start",
    icon: Rocket,
    title: "Premier démarrage après un remix",
    subtitle: "Les actions à faire avant tout le reste",
    badge: "Essentiel",
    intro:
      "Quand tu viens de remixer le projet, ton site est en ligne mais utilise encore les valeurs par défaut. Cette série d'actions sécurise ton compte et prépare la boutique avant les personnalisations.",
    steps: [
      {
        title: "1. Sécuriser le compte admin principal",
        description:
          "Le compte 'plugs market' est créé automatiquement avec le rôle Admin. Connecte-toi avec, puis change immédiatement son mot de passe et garde précieusement la phrase de récupération de 16 mots.",
        path: "Profil → Paramètres → Changer le mot de passe",
        tips: [
          "La phrase de 16 mots est le SEUL moyen de récupérer le compte si tu perds le mot de passe.",
          "Note-la sur papier ou dans un gestionnaire de mots de passe, jamais en clair sur le site.",
        ],
      },
      {
        title: "2. Vérifier les connecteurs du workspace",
        description:
          "Après un remix, les connecteurs (Google Drive, Telegram, Discord…) doivent être reliés à TON workspace. Ouvre chaque section concernée et reconnecte-les si demandé.",
        path: "Outils → Bot Telegram / Bot Discord / Sauvegarde",
      },
      {
        title: "3. Activer la sauvegarde automatique",
        description:
          "Connecte Google Drive et programme une sauvegarde quotidienne. C'est ta garantie en cas de problème.",
        path: "Outils → Sauvegarde automatique",
      },
      {
        title: "4. Mettre en place la sync GitHub Actions",
        description:
          "Si tu veux recevoir automatiquement les mises à jour du template d'origine, copie le workflow proposé dans ton dépôt GitHub.",
        path: "Outils → Sync Remix",
      },
    ],
  },
  {
    id: "catalog",
    icon: Store,
    title: "Construire ton catalogue",
    subtitle: "Menus, catégories, produits et variantes",
    badge: "Essentiel",
    intro:
      "Le catalogue est hiérarchique : Menus → Catégories → Produits → Variantes. Crée la structure de haut en bas pour éviter les allers-retours.",
    steps: [
      {
        title: "1. Créer les menus principaux",
        description:
          "Les menus sont le premier niveau de navigation du site (ex : 'Indoor', 'Outdoor', 'Hash').",
        path: "Boutique → Gérer les menus",
      },
      {
        title: "2. Ajouter des catégories à chaque menu",
        description:
          "Les catégories regroupent des produits similaires à l'intérieur d'un menu.",
        path: "Boutique → Choisir un menu → Catégories",
      },
      {
        title: "3. Créer les produits",
        description:
          "Ajoute photos, vidéos, description, et associe-les à une catégorie. Pense à charger des images compressées pour la performance mobile.",
        path: "Boutique → Produits",
      },
      {
        title: "4. Définir les variantes et prix",
        description:
          "Chaque produit peut avoir plusieurs déclinaisons (1g, 5g, 10g…) avec leur propre prix et stock.",
        path: "Boutique → Produits → Variantes",
      },
      {
        title: "5. Configurer la livraison",
        description:
          "Définis les modes (Meetup, envoi postal…) et les zones desservies.",
        path: "Boutique → Livraison",
      },
    ],
  },
  {
    id: "branding",
    icon: Palette,
    title: "Personnaliser l'apparence du site",
    subtitle: "Identité visuelle, hero, contenus statiques",
    badge: "Recommandé",
    intro:
      "Adapte le site à ton image avant de communiquer dessus. Tous les éléments visibles publiquement se modifient depuis la section Website.",
    steps: [
      {
        title: "1. Modifier le nom du site et la meta description",
        description:
          "Important pour le référencement Google et le partage sur les réseaux sociaux.",
        path: "Website → Informations générales",
      },
      {
        title: "2. Personnaliser le thème (couleurs et polices)",
        description:
          "Choisis tes couleurs néon, le mode clair/sombre par défaut et les polices.",
        path: "Website → Thème",
      },
      {
        title: "3. Remplacer la bannière d'accueil",
        description:
          "Uploade une image ou une vidéo de hero qui présente ton activité.",
        path: "Website → Hero Banner",
      },
      {
        title: "4. Rédiger la FAQ",
        description:
          "Ajoute les questions fréquentes pour réduire les sollicitations support.",
        path: "Dashboard → FAQ",
      },
      {
        title: "5. Mettre à jour CGU et Politique de confidentialité",
        description:
          "Adapte les pages légales à ton activité (nom commercial, contact, juridiction).",
        path: "Website → Pages légales",
      },
    ],
  },
  {
    id: "payments",
    icon: Wallet,
    title: "Configurer les paiements crypto",
    subtitle: "Wallets BTC, LTC et ETH",
    badge: "Essentiel",
    intro:
      "Sans wallet configuré, aucune commande payée ne peut être encaissée. Chaque réseau a sa propre configuration.",
    steps: [
      {
        title: "1. Configurer le wallet Bitcoin",
        description:
          "Renseigne l'adresse de réception (xpub recommandé pour générer une adresse unique par commande).",
        path: "Boutique → Wallet BTC",
      },
      {
        title: "2. Configurer le wallet Litecoin",
        description: "Même principe pour Litecoin.",
        path: "Boutique → Wallet LTC",
      },
      {
        title: "3. Configurer le wallet Ethereum",
        description:
          "Adresse Ethereum publique pour recevoir les paiements ETH/ERC-20.",
        path: "Boutique → Wallet ETH",
      },
      {
        title: "4. Activer les méthodes de paiement",
        description:
          "Choisis les cryptos que tu acceptes et leur ordre d'affichage au checkout.",
        path: "Boutique → Méthodes de paiement",
      },
    ],
  },
  {
    id: "telegram",
    icon: Bot,
    title: "Mettre en place le bot Telegram",
    subtitle: "Notifications, accueil, annonces",
    badge: "Recommandé",
    intro:
      "Le bot Telegram sert à notifier les clients, accueillir les nouveaux utilisateurs et diffuser des annonces.",
    steps: [
      {
        title: "1. Créer un bot avec @BotFather",
        description:
          "Sur Telegram, parle à @BotFather, fais /newbot, récupère le token.",
      },
      {
        title: "2. Coller le token dans l'admin",
        description:
          "Renseigne le token, le webhook se configure automatiquement.",
        path: "Outils → Bot Telegram → Configuration",
      },
      {
        title: "3. Personnaliser le message d'accueil",
        description: "Premier message envoyé quand un utilisateur fait /start.",
        path: "Outils → Bot Telegram → Message d'accueil",
      },
      {
        title: "4. Activer les notifications admin",
        description:
          "Reçois sur Telegram les notifs importantes (nouvelle commande, ticket, etc.).",
        path: "Outils → Bot Telegram → Notifications Bot",
      },
    ],
  },
  {
    id: "discord",
    icon: MessageSquare,
    title: "Mettre en place le bot Discord",
    subtitle: "Communauté, automod, tickets",
    badge: "Optionnel",
    intro:
      "Le bot Discord gère la communauté : automod, tickets de support, annonces, voice hubs, autopost produits.",
    steps: [
      {
        title: "1. Créer une application Discord",
        description:
          "Sur https://discord.com/developers, crée une application et un bot, copie le token.",
      },
      {
        title: "2. Coller le token et inviter le bot",
        description:
          "Renseigne le token puis utilise le lien d'invitation généré pour ajouter le bot à ton serveur.",
        path: "Outils → Bot Discord → Configuration",
      },
      {
        title: "3. Configurer l'automod",
        description:
          "Active les modules : mots interdits, anti-invites, anti-liens, anti-mentions, anti-spam.",
        path: "Outils → Bot Discord → AutoMod",
      },
      {
        title: "4. Préparer le panneau de tickets",
        description:
          "Personnalise les catégories de tickets et le message du panneau public.",
        path: "Outils → Bot Discord → Tickets",
      },
    ],
  },
  {
    id: "backup",
    icon: CloudUpload,
    title: "Sauvegarde automatique sur Google Drive",
    subtitle: "Protéger tes données",
    badge: "Essentiel",
    intro:
      "Le système export régulièrement la base de données vers ton Google Drive. En cas de problème, tu peux restaurer.",
    steps: [
      {
        title: "1. Connecter Google Drive",
        description:
          "Autorise l'accès depuis l'admin. Les sauvegardes sont stockées dans un dossier dédié.",
        path: "Outils → Sauvegarde automatique",
      },
      {
        title: "2. Choisir la fréquence",
        description:
          "Quotidienne recommandée. Tu peux aussi déclencher une sauvegarde manuelle à tout moment.",
      },
      {
        title: "3. Vérifier les premières sauvegardes",
        description:
          "Ouvre Drive 24 h après pour confirmer que les fichiers arrivent bien.",
      },
    ],
  },
  {
    id: "sync",
    icon: RefreshCw,
    title: "Recevoir les mises à jour du template",
    subtitle: "GitHub Actions, sync upstream",
    badge: "Recommandé",
    intro:
      "Si tu as remixé le projet via GitHub, tu peux automatiquement récupérer les évolutions du template original sans perdre tes modifs.",
    steps: [
      {
        title: "1. Ouvrir l'outil Sync Remix",
        description: "Tu y trouveras le workflow YAML prêt à copier.",
        path: "Outils → Sync Remix",
      },
      {
        title: "2. Coller les fichiers dans ton dépôt GitHub",
        description:
          "Ajoute-les dans .github/workflows/ puis commit. La sync tournera automatiquement.",
      },
      {
        title: "3. Vérifier les Pull Requests",
        description:
          "À chaque mise à jour upstream, une PR est créée. Relis-la avant de merger.",
      },
    ],
  },
  {
    id: "security",
    icon: ShieldCheck,
    title: "Sécurité et bonnes pratiques",
    subtitle: "Protéger l'admin et les données",
    badge: "Essentiel",
    intro:
      "Quelques règles simples qui évitent 99 % des problèmes.",
    steps: [
      {
        title: "Ne JAMAIS partager la phrase de 16 mots",
        description:
          "Elle donne accès complet au compte admin. Aucun support légitime ne te la demandera.",
      },
      {
        title: "Utiliser des grades minimum",
        description:
          "Crée un compte Demo Admin (lecture seule) pour montrer le back-office sans risque.",
        path: "Users → Gestion des grades",
      },
      {
        title: "Bannir plutôt que supprimer",
        description:
          "Le bannissement conserve l'historique des actions, utile en cas de litige.",
        path: "Users → Bannis",
      },
      {
        title: "Surveiller les logs de session",
        description:
          "Vérifie régulièrement les connexions actives de ton compte.",
        path: "Profil → Paramètres → Sessions",
      },
    ],
  },
  {
    id: "communication",
    icon: Megaphone,
    title: "Communiquer avec les clients",
    subtitle: "Annonces, changelogs, autopost",
    badge: "Optionnel",
    intro:
      "Tiens ta communauté informée des nouveautés, produits et changements.",
    steps: [
      {
        title: "1. Annonces Telegram",
        description:
          "Diffuse un message à tous les utilisateurs du bot ou à un canal/groupe précis.",
        path: "Outils → Bot Telegram → Annonces",
      },
      {
        title: "2. Annonces Discord",
        description:
          "Programme et envoie des annonces sur tes salons Discord.",
        path: "Outils → Bot Discord → Annonces",
      },
      {
        title: "3. Autopost des nouveaux produits",
        description:
          "Active l'autopost Discord : chaque nouveau produit est publié automatiquement.",
        path: "Outils → Bot Discord → Autopost produits",
      },
      {
        title: "4. Publier le changelog automatiquement",
        description:
          "À chaque nouvelle version, le bot Discord peut poster les notes de mise à jour.",
        path: "Outils → Changelogs",
      },
    ],
  },
];

const BADGE_COLORS: Record<NonNullable<Guide["badge"]>, string> = {
  Essentiel: "bg-destructive/15 text-destructive border-destructive/30",
  Recommandé: "bg-primary/15 text-primary border-primary/30",
  Optionnel: "bg-muted text-muted-foreground border-border",
};

const AdminGuides = ({ onBack }: AdminGuidesProps) => {
  const [openGuide, setOpenGuide] = useState<string | undefined>(GUIDES[0]?.id);

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <BookOpen className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">
          Guides &amp; Tutoriels
        </h2>
      </div>

      <p className="text-sm text-muted-foreground mb-6">
        Des guides étape par étape, écrits à partir de la configuration réelle
        de cette application. Suis-les dans l'ordre pour partir d'un remix tout
        neuf et arriver à une boutique entièrement opérationnelle.
      </p>

      <Accordion
        type="single"
        collapsible
        value={openGuide}
        onValueChange={setOpenGuide}
        className="space-y-3"
      >
        {GUIDES.map((guide) => {
          const Icon = guide.icon;
          return (
            <AccordionItem
              key={guide.id}
              value={guide.id}
              className="rounded-xl border bg-card/60 backdrop-blur-sm card-neon-border px-4"
            >
              <AccordionTrigger className="hover:no-underline py-4">
                <div className="flex items-start gap-3 text-left flex-1">
                  <div className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary shrink-0">
                    <Icon size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">{guide.title}</span>
                      {guide.badge && (
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${BADGE_COLORS[guide.badge]}`}
                        >
                          {guide.badge}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {guide.subtitle}
                    </p>
                  </div>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pb-4">
                <p className="text-sm text-muted-foreground mb-4">
                  {guide.intro}
                </p>
                <ol className="space-y-3">
                  {guide.steps.map((step, idx) => (
                    <li
                      key={idx}
                      className="rounded-lg border bg-background/40 p-3"
                    >
                      <p className="font-medium text-sm">{step.title}</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        {step.description}
                      </p>
                      {step.path && (
                        <p className="text-xs text-primary mt-2 font-mono">
                          📍 {step.path}
                        </p>
                      )}
                      {step.tips && step.tips.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {step.tips.map((tip, i) => (
                            <li
                              key={i}
                              className="text-xs text-muted-foreground flex gap-2"
                            >
                              <span className="text-primary">›</span>
                              <span>{tip}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
    </div>
  );
};

export default AdminGuides;
