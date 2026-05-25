import { ArrowLeft, ShoppingBag, Star, HelpCircle, User, Wallet, ShoppingCart, MessageCircle, Settings, Key, LayoutDashboard, Users, Store, Bot, Globe, BarChart3, Shield, Send, FileText, Bell, Lock, Sparkles, Puzzle, MessagesSquare, Smile, AtSign, Reply, Image as ImageIcon, Sticker, Palette, Smartphone, Truck, Tag, CreditCard, Headset, ScrollText, Database, Ban, Link2, Megaphone, Users2, Zap, Eye, Search, Filter, Heart, Gift, TrendingUp, Award, Layers, Move, Download, Upload, Clock, RefreshCw, ShieldCheck, Fingerprint, MousePointer2, Crown, Flame, Rocket } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";

interface FeatureItem {
  icon: React.ReactNode;
  title: string;
  description: string;
  badge?: string;
}

interface FeatureSection {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  features: FeatureItem[];
}

const sections: FeatureSection[] = [
  {
    title: "Catalogue & Shopping",
    subtitle: "Une boutique pensée pour scroller, filtrer et trouver en 3 secondes.",
    icon: <ShoppingBag size={18} className="text-primary" />,
    features: [
      { icon: <Store size={16} />, title: "Catalogue 100% dynamique", description: "Menus, catégories et sous-catégories gérés par l'équipe en direct — aucune mise à jour requise côté client." },
      { icon: <Filter size={16} />, title: "Filtres ultra rapides", description: "Affichage en grille 2 colonnes, filtres instantanés par catégorie sans rechargement de page." },
      { icon: <Sparkles size={16} />, title: "Fiches produit enrichies", description: "Descriptions BBCode formatées, galerie d'images, lecteur vidéo intégré et carrousel plein écran." },
      { icon: <Layers size={16} />, title: "Variantes & déclinaisons", description: "Plusieurs prix, formats et stocks par produit avec sélecteur visuel sur la fiche.", badge: "Pro" },
      { icon: <ShoppingCart size={16} />, title: "Panier persistant cross-device", description: "Vos articles vous suivent entre mobile, desktop et Telegram — sauvegardés côté serveur." },
      { icon: <Star size={16} />, title: "Avis & notes étoilées", description: "Notez de 1 à 5, commentez et publiez en anonyme si vous préférez la discrétion." },
      { icon: <Tag size={16} />, title: "Coupons & codes promo", description: "Réductions en % ou montant fixe, validité limitée et compteur d'utilisations max." },
      { icon: <Truck size={16} />, title: "Modes de livraison flexibles", description: "Plusieurs méthodes avec champs personnalisés (adresse, point relais, etc.) selon le choix." },
      { icon: <Eye size={16} />, title: "Compteurs de vues & ventes", description: "Statistiques affichées sur chaque fiche produit pour mesurer la popularité." },
    ],
  },
  {
    title: "Paiements & Portefeuille",
    subtitle: "Tout encaisser, tout dépenser, en crypto comme en PCS — sans friction.",
    icon: <CreditCard size={18} className="text-primary" />,
    features: [
      { icon: <Wallet size={16} />, title: "Bitcoin (BTC)", description: "Facturation BTCPay Server, adresse dédiée par commande et confirmation on-chain automatique." },
      { icon: <Wallet size={16} />, title: "Litecoin (LTC)", description: "Paiements rapides et frais minimes via générateur de factures LTC intégré." },
      { icon: <Wallet size={16} />, title: "Ethereum (ETH)", description: "Support natif ETH avec vérification de transaction et conversion EUR en temps réel." },
      { icon: <CreditCard size={16} />, title: "Recharge par ticket PCS", description: "Créditez votre solde par tickets PCS pour payer ensuite sans crypto." },
      { icon: <Wallet size={16} />, title: "Portefeuille interne", description: "Solde affiché en permanence, paiement en un clic et historique détaillé des mouvements." },
      { icon: <FileText size={16} />, title: "Factures téléchargeables", description: "Chaque transaction génère une facture consultable depuis votre profil." },
      { icon: <ShieldCheck size={16} />, title: "Anti double paiement", description: "Verrou anti double-clic et protection contre les débits accidentels au checkout." },
      { icon: <Clock size={16} />, title: "Expiration automatique", description: "Les factures crypto expirent proprement pour libérer les adresses inutilisées." },
    ],
  },
  {
    title: "Tchat Groupe Communautaire",
    subtitle: "Une vraie messagerie temps réel, façon Telegram, intégrée au site.",
    icon: <MessagesSquare size={18} className="text-primary" />,
    features: [
      { icon: <Zap size={16} />, title: "Synchronisation quasi-instantanée", description: "Polling intelligent toutes les secondes — vous voyez les messages arriver presque en live.", badge: "Live" },
      { icon: <Smile size={16} />, title: "Réactions emoji multiples", description: "Réagissez avec n'importe quel emoji, comptez les votes et voyez qui a réagi quoi.", badge: "Nouveau" },
      { icon: <Reply size={16} />, title: "Réponses citées", description: "Cliquez pour répondre à un message précis avec aperçu cliquable qui scroll au message d'origine." },
      { icon: <AtSign size={16} />, title: "Mentions @membre", description: "Tapez @ pour mentionner, bulle flottante apparaît au destinataire pour sauter au message." },
      { icon: <ImageIcon size={16} />, title: "Images compressées & albums", description: "Compression automatique côté client, envoi multi-images groupées en albums élégants." },
      { icon: <Sticker size={16} />, title: "Stickers & emojis custom", description: "Packs personnalisés gérés par l'équipe, sélecteur dédié intégré au composer." },
      { icon: <Search size={16} />, title: "Tenor GIF intégré", description: "Cherchez et envoyez des GIFs animés directement depuis la barre de message." },
      { icon: <Users size={16} />, title: "Liste des membres actifs", description: "Page dédiée listant les participants du tchat avec avatar et grade." },
      { icon: <Ban size={16} />, title: "Modération propre", description: "Suppression de messages, bans temporaires ou permanents et purge globale pour l'admin." },
    ],
  },
  {
    title: "Compte, Auth & Sécurité",
    subtitle: "Sans email, sans téléphone — juste 16 mots et du chiffrement militaire.",
    icon: <Shield size={18} className="text-primary" />,
    features: [
      { icon: <Key size={16} />, title: "Seed phrase 16 mots", description: "Inscription anonyme, récupération de compte sans email ni numéro — vous gardez le contrôle." },
      { icon: <Fingerprint size={16} />, title: "Pseudo normalisé NFKC", description: "Anti-usurpation grâce à la normalisation Unicode des pseudonymes à l'inscription." },
      { icon: <Lock size={16} />, title: "Chiffrement AES-256-GCM", description: "Noms produits, descriptions et messages sensibles chiffrés côté serveur." },
      { icon: <ShieldCheck size={16} />, title: "Bcrypt + sessions signées", description: "Mots de passe hashés avec bcrypt, tokens de session révocables à tout moment." },
      { icon: <Ban size={16} />, title: "Anti brute-force & rate-limit", description: "Limitation par IP, blocage progressif des tentatives échouées sur tous les endpoints sensibles." },
      { icon: <Crown size={16} />, title: "Grades & promotion auto", description: "Membre, Client (auto après 1er achat) et Admin avec privilèges étendus." },
      { icon: <Settings size={16} />, title: "Paramètres du compte", description: "Changement de mot de passe, modification du pseudo et suppression définitive du compte." },
    ],
  },
  {
    title: "Commandes & Support",
    subtitle: "Suivi limpide, support réactif, FAQ qui répond avant que vous ne demandiez.",
    icon: <Headset size={18} className="text-primary" />,
    features: [
      { icon: <FileText size={16} />, title: "Historique des commandes", description: "Détail complet par commande : articles, prix, statut, méthode de paiement et facture liée." },
      { icon: <MessageCircle size={16} />, title: "Tickets de support chiffrés", description: "Ouvrez un ticket rattaché à une commande, conversation chiffrée avec l'équipe." },
      { icon: <Bell size={16} />, title: "Notifications statut", description: "Reçues en live + Telegram dès qu'un statut change (validée, expédiée, livrée)." },
      { icon: <HelpCircle size={16} />, title: "FAQ dynamique", description: "Questions/réponses gérées par l'admin, réorganisables par glisser-déposer." },
      { icon: <FileText size={16} />, title: "Pages légales à jour", description: "Conditions Générales d'Utilisation et Politique de confidentialité conformes." },
    ],
  },
  {
    title: "Telegram — Bot & Mini App",
    subtitle: "Toute la boutique dans Telegram, plus un canal direct vers chaque acheteur.",
    icon: <Send size={18} className="text-primary" />,
    features: [
      { icon: <Bot size={16} />, title: "Mini App native", description: "Lancez la boutique entière depuis Telegram, viewport étendu et thème adapté automatiquement." },
      { icon: <Bell size={16} />, title: "Notifications personnalisées", description: "Statut commande, réponse ticket, recharge créditée — directement en MP du bot." },
      { icon: <Megaphone size={16} />, title: "Annonces broadcast", description: "Envoi groupé d'annonces à tous les utilisateurs ayant interagi avec le bot." },
      { icon: <Link2 size={16} />, title: "Liens vendeur par catégorie", description: "Boutons Telegram contextuels selon la catégorie pour contacter le bon interlocuteur." },
      { icon: <Users2 size={16} />, title: "Canaux & groupes liés", description: "Suivi des canaux/groupes où le bot est présent, vue détail par groupe." },
      { icon: <TrendingUp size={16} />, title: "Suivi des interactions", description: "Compteur de messages par utilisateur, dernière activité et historique." },
      { icon: <Ban size={16} />, title: "Modération bot", description: "Ban temporaire ou permanent depuis le panel admin, sans quitter le site." },
      { icon: <MessageCircle size={16} />, title: "Message d'accueil custom", description: "Personnalisez le message envoyé à chaque nouveau /start avec variables dynamiques." },
    ],
  },
  {
    title: "Plugins & API Développeur",
    subtitle: "Branchez vos propres outils — webhooks signés et clés API granulaires.",
    icon: <Puzzle size={18} className="text-primary" />,
    features: [
      { icon: <Puzzle size={16} />, title: "Registre de plugins", description: "Activez, désactivez et configurez chaque plugin individuellement depuis le panel." },
      { icon: <Globe size={16} />, title: "Webhooks signés HMAC-SHA256", description: "Abonnez-vous aux événements (commande, inscription, login) avec signature pour vérifier l'origine." },
      { icon: <Key size={16} />, title: "Clés API granulaires", description: "Permissions fines par clé : lecture seule, écriture commandes, accès utilisateurs, etc." },
      { icon: <FileText size={16} />, title: "Documentation Markdown", description: "Doc complète téléchargeable pour développer vos intégrations rapidement." },
      { icon: <RefreshCw size={16} />, title: "Évènements temps réel", description: "Réception immédiate des évènements sur vos endpoints dès qu'ils sont déclenchés." },
    ],
  },
  {
    title: "Admin — Boutique",
    subtitle: "Pilotez la boutique du bout des doigts, sans toucher au code.",
    icon: <Store size={18} className="text-primary" />,
    features: [
      { icon: <Store size={16} />, title: "Produits, menus & catégories", description: "CRUD complet avec drag & drop pour réordonner, support des variantes et des stocks." },
      { icon: <Headset size={16} />, title: "Service client unifié", description: "Tableau combiné des commandes et tickets pour répondre vite et bien." },
      { icon: <Truck size={16} />, title: "Configuration shipping", description: "Créez vos modes de livraison avec champs dynamiques personnalisés." },
      { icon: <Tag size={16} />, title: "Coupons & promotions", description: "Génération de codes, suivi des usages et désactivation en un clic." },
      { icon: <CreditCard size={16} />, title: "Wallets BTC / LTC / ETH / PCS", description: "Activez chaque méthode séparément et configurez le wallet de réception." },
      { icon: <Star size={16} />, title: "Modération des avis", description: "Validez, supprimez ou masquez les avis déposés sur les produits." },
      { icon: <BarChart3 size={16} />, title: "Stocks en temps réel", description: "Vue par produit/variante avec alertes visuelles sur les ruptures." },
    ],
  },
  {
    title: "Admin — Site, Outils & Personnalisation",
    subtitle: "Dashboard modulaire, thème néon sur-mesure et tous les outils pour grandir.",
    icon: <LayoutDashboard size={18} className="text-primary" />,
    features: [
      { icon: <Move size={16} />, title: "Dashboard draggable", description: "Widgets réorganisables au doigt, ordre sauvegardé par admin." },
      { icon: <Users size={16} />, title: "Gestion utilisateurs", description: "Liste complète, recherche, modification de grade et suppression de comptes." },
      { icon: <Globe size={16} />, title: "Personnalisation du site", description: "Titre, slogan, bannière image ou vidéo, liens sociaux — modifiable en live." },
      { icon: <Palette size={16} />, title: "Thème & couleurs néon", description: "Personnalisez la palette cyan/violet en HSL avec preview instantanée." },
      { icon: <Smartphone size={16} />, title: "PWA installable", description: "Icône d'application, manifest et installation possible depuis le navigateur mobile." },
      { icon: <Sticker size={16} />, title: "Packs stickers & emojis", description: "Upload, organisation et gestion des packs disponibles dans le tchat." },
      { icon: <HelpCircle size={16} />, title: "FAQ & section Infos", description: "CRUD complet avec drag & drop sur les questions fréquentes." },
      { icon: <MessagesSquare size={16} />, title: "Modération du tchat", description: "On/off global, bans, purge globale et suppression individuelle des messages." },
      { icon: <BarChart3 size={16} />, title: "Statistiques avancées", description: "Graphiques des ventes, courbes d'utilisateurs, top produits et revenus par période." },
      { icon: <Bot size={16} />, title: "Console Telegram complète", description: "Config token, utilisateurs, groupes, annonces, accueil, notifications & liens contact." },
      { icon: <Puzzle size={16} />, title: "Plugins & API", description: "Gestion centralisée des plugins, webhooks, clés API et accès dev." },
      { icon: <Database size={16} />, title: "Export & Import DB", description: "Sauvegarde JSON complète et restauration en un clic depuis le panel." },
      { icon: <ScrollText size={16} />, title: "Changelogs publics", description: "Publiez vos notes de mise à jour visibles par tous les utilisateurs." },
      { icon: <Rocket size={16} />, title: "Distribution Remix", description: "Le projet est partageable comme template via Remix pour démarrer une nouvelle boutique." },
    ],
  },
];

const FeaturesPage = () => {
  const navigate = useNavigate();
  const totalFeatures = sections.reduce((acc, s) => acc + s.features.length, 0);

  return (
    <div className="min-h-screen bg-background pb-12">
      <div className="px-4 py-6 max-w-2xl mx-auto">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="mb-4">
          <ArrowLeft size={20} />
        </Button>

        <div className="flex items-center gap-2 mb-2">
          <Flame size={22} className="text-primary" />
          <h1 className="font-display text-2xl font-bold neon-text">
            Nos Fonctionnalités
          </h1>
        </div>
        <p className="text-muted-foreground text-sm mb-3">
          Tout ce que la plateforme sait faire — du catalogue au tchat, du bot Telegram à l'API dev.
        </p>
        <div className="flex flex-wrap gap-2 mb-8">
          <span className="text-[10px] uppercase tracking-wider px-2 py-1 rounded-full bg-primary/10 text-primary border border-primary/30">
            {sections.length} sections
          </span>
          <span className="text-[10px] uppercase tracking-wider px-2 py-1 rounded-full bg-secondary/10 text-secondary border border-secondary/30">
            {totalFeatures} fonctionnalités
          </span>
          <span className="text-[10px] uppercase tracking-wider px-2 py-1 rounded-full bg-accent/10 text-accent-foreground border border-accent/30">
            mis à jour en continu
          </span>
        </div>

        <div className="space-y-10">
          {sections.map((section) => (
            <div key={section.title}>
              <div className="flex items-center gap-2 mb-1">
                {section.icon}
                <h2 className="text-base font-semibold text-foreground">{section.title}</h2>
              </div>
              <p className="text-xs text-muted-foreground mb-4 italic">{section.subtitle}</p>
              <div className="space-y-2">
                {section.features.map((feature) => (
                  <div
                    key={feature.title}
                    className="flex items-start gap-3 p-3 rounded-xl bg-card card-neon-border"
                  >
                    <div className="mt-0.5 text-primary shrink-0">{feature.icon}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-medium text-foreground">{feature.title}</p>
                        {feature.badge && (
                          <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/40">
                            {feature.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{feature.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default FeaturesPage;
