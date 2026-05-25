import { ArrowLeft, ShoppingBag, Star, HelpCircle, User, Wallet, ShoppingCart, MessageCircle, Settings, Key, LayoutDashboard, Users, Store, Bot, Globe, BarChart3, Shield, Send, FileText, Bell, Lock, Sparkles, Puzzle, MessagesSquare, Smile, AtSign, Reply, Image as ImageIcon, Sticker, Palette, Smartphone, Truck, Tag, CreditCard, Headset, ScrollText, Database, Ban, Link2, Megaphone, Users2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";

interface FeatureItem {
  icon: React.ReactNode;
  title: string;
  description: string;
}

interface FeatureSection {
  title: string;
  icon: React.ReactNode;
  features: FeatureItem[];
}

const sections: FeatureSection[] = [
  {
    title: "Catalogue & Achats",
    icon: <ShoppingBag size={18} className="text-primary" />,
    features: [
      { icon: <Store size={16} />, title: "Catalogue dynamique", description: "Parcourez les produits classés par menus, catégories et sous-catégories avec filtrage instantané." },
      { icon: <Sparkles size={16} />, title: "Fiches produit enrichies", description: "Descriptions BBCode, images, vidéos et variantes de prix multiples par produit." },
      { icon: <ShoppingCart size={16} />, title: "Panier persistant", description: "Vos articles sont sauvegardés automatiquement entre les sessions et appareils." },
      { icon: <Star size={16} />, title: "Avis & Notes", description: "Lisez et déposez des avis avec note étoilée et option d'anonymat." },
      { icon: <Tag size={16} />, title: "Coupons de réduction", description: "Appliquez des codes promo (pourcentage ou montant fixe) directement au panier." },
      { icon: <Truck size={16} />, title: "Méthodes de livraison", description: "Plusieurs options de shipping avec formulaires personnalisés selon la méthode choisie." },
    ],
  },
  {
    title: "Paiements",
    icon: <CreditCard size={18} className="text-primary" />,
    features: [
      { icon: <Wallet size={16} />, title: "Multi-crypto", description: "Paiements en Bitcoin (BTC), Litecoin (LTC) et Ethereum (ETH) via factures dédiées." },
      { icon: <CreditCard size={16} />, title: "Recharge PCS", description: "Rechargez votre solde par tickets PCS en plus des cryptos." },
      { icon: <Wallet size={16} />, title: "Portefeuille intégré", description: "Solde interne pour payer en un clic, historique complet des transactions et factures." },
      { icon: <Shield size={16} />, title: "Protection double paiement", description: "Sécurité anti double-clic empêchant tout débit accidentel lors du checkout." },
    ],
  },
  {
    title: "Tchat Groupe Communautaire",
    icon: <MessagesSquare size={18} className="text-primary" />,
    features: [
      { icon: <MessagesSquare size={16} />, title: "Messagerie en temps réel", description: "Discutez avec la communauté avec synchronisation quasi-instantanée des messages." },
      { icon: <Smile size={16} />, title: "Réactions emoji", description: "Réagissez aux messages style Telegram avec compteurs et liste des participants par réaction." },
      { icon: <Reply size={16} />, title: "Réponses & citations", description: "Répondez à un message précis avec aperçu cliquable du message d'origine." },
      { icon: <AtSign size={16} />, title: "Mentions @membre", description: "Mentionnez un membre pour le notifier avec bulle flottante de saut au message." },
      { icon: <ImageIcon size={16} />, title: "Partage d'images", description: "Envoyez des photos compressées automatiquement, groupées en albums." },
      { icon: <Sticker size={16} />, title: "Stickers & emojis custom", description: "Packs de stickers et emojis personnalisés gérés par l'équipe." },
      { icon: <Users size={16} />, title: "Liste des membres", description: "Consultez les participants actifs du tchat depuis l'écran dédié." },
    ],
  },
  {
    title: "Compte & Sécurité",
    icon: <User size={18} className="text-primary" />,
    features: [
      { icon: <Key size={16} />, title: "Phrase de récupération 16 mots", description: "Inscription sécurisée avec seed phrase pour récupérer votre compte sans email." },
      { icon: <Settings size={16} />, title: "Paramètres du compte", description: "Pseudonyme, grade, changement de mot de passe et suppression du compte." },
      { icon: <Shield size={16} />, title: "Grades utilisateurs", description: "Système de grades (membre, Clients, Admin) avec promotion automatique après achat." },
      { icon: <Lock size={16} />, title: "Sécurité renforcée", description: "Chiffrement AES-256-GCM, anti brute-force, rate-limiting et sessions sécurisées." },
    ],
  },
  {
    title: "Commandes & Support",
    icon: <Headset size={18} className="text-primary" />,
    features: [
      { icon: <FileText size={16} />, title: "Suivi des commandes", description: "Historique complet avec statut, détail des articles et factures associées." },
      { icon: <MessageCircle size={16} />, title: "Tickets de support", description: "Ouvrez un ticket lié à une commande et échangez avec l'équipe (messages chiffrés)." },
      { icon: <HelpCircle size={16} />, title: "FAQ dynamique", description: "Réponses aux questions fréquentes gérées et réorganisables par l'équipe." },
      { icon: <FileText size={16} />, title: "Pages légales", description: "Conditions Générales d'Utilisation et Politique de confidentialité accessibles." },
    ],
  },
  {
    title: "Telegram",
    icon: <Send size={18} className="text-primary" />,
    features: [
      { icon: <Bot size={16} />, title: "Bot & Mini App", description: "Accédez à la boutique directement depuis Telegram via la Mini App intégrée." },
      { icon: <Bell size={16} />, title: "Notifications personnalisées", description: "Recevez statut de commande, réponses tickets et recharges par message privé du bot." },
      { icon: <Megaphone size={16} />, title: "Annonces broadcast", description: "Recevez les annonces officielles via le bot Telegram." },
      { icon: <Link2 size={16} />, title: "Liens contact par catégorie", description: "Liens Telegram dédiés aux vendeurs selon la catégorie de la boutique." },
      { icon: <Users size={16} />, title: "Communauté & modération", description: "Suivi des interactions, compteur de messages et système de ban temporaire ou permanent." },
    ],
  },
  {
    title: "Plugins & API Développeur",
    icon: <Puzzle size={18} className="text-primary" />,
    features: [
      { icon: <Puzzle size={16} />, title: "Registre de plugins", description: "Plugins activables avec configuration personnalisée par instance." },
      { icon: <Globe size={16} />, title: "Webhooks signés", description: "Abonnement aux événements (commande, inscription, connexion) signés HMAC-SHA256." },
      { icon: <Key size={16} />, title: "Clés API granulaires", description: "Générez des clés API avec permissions fines pour intégrer des services externes." },
      { icon: <FileText size={16} />, title: "Documentation Markdown", description: "Téléchargez la doc complète pour développer vos propres plugins." },
    ],
  },
  {
    title: "Administration — Boutique",
    icon: <Store size={18} className="text-primary" />,
    features: [
      { icon: <Store size={16} />, title: "Gestion produits", description: "CRUD complet sur menus, catégories, sous-catégories, variantes et stocks." },
      { icon: <Headset size={16} />, title: "Service Client", description: "Tableau unifié des commandes et tickets clients." },
      { icon: <Truck size={16} />, title: "Shipping", description: "Configuration des méthodes de livraison et de leurs champs." },
      { icon: <Tag size={16} />, title: "Coupons / Promos", description: "Création et gestion des codes promotionnels." },
      { icon: <CreditCard size={16} />, title: "Modes de paiement", description: "Activez/désactivez BTC, LTC, ETH et PCS et configurez chaque wallet." },
      { icon: <Star size={16} />, title: "Modération des avis", description: "Validation et suppression des avis produits déposés." },
    ],
  },
  {
    title: "Administration — Site & Outils",
    icon: <LayoutDashboard size={18} className="text-primary" />,
    features: [
      { icon: <LayoutDashboard size={16} />, title: "Dashboard avec widgets", description: "Vue d'ensemble avec widgets réorganisables par glisser-déposer." },
      { icon: <Users size={16} />, title: "Gestion des utilisateurs", description: "Liste des membres, modification des grades et gestion des comptes." },
      { icon: <Globe size={16} />, title: "Personnalisation du site", description: "Titre, slogan, bannière image/vidéo et liens sociaux modifiables en direct." },
      { icon: <Palette size={16} />, title: "Thème & couleurs", description: "Personnalisez la palette de couleurs néon du site." },
      { icon: <Smartphone size={16} />, title: "Icône PWA", description: "Icône d'application pour l'ajout à l'écran d'accueil." },
      { icon: <Sticker size={16} />, title: "Stickers & emojis", description: "Gestion des packs de stickers et emojis du tchat." },
      { icon: <HelpCircle size={16} />, title: "FAQ & Infos", description: "Ajout, modification et réorganisation des questions fréquentes." },
      { icon: <MessagesSquare size={16} />, title: "Modération tchat", description: "Activation/désactivation du tchat, bans utilisateurs et purge des messages." },
      { icon: <BarChart3 size={16} />, title: "Statistiques avancées", description: "Graphiques détaillés des ventes, utilisateurs et activité." },
      { icon: <Bot size={16} />, title: "Console Telegram", description: "Configuration du bot, utilisateurs, groupes, annonces, message d'accueil et notifications." },
      { icon: <Puzzle size={16} />, title: "Plugins & API", description: "Gestion des plugins, webhooks, clés API et documentation développeur." },
      { icon: <Database size={16} />, title: "Base de données", description: "Export et import des données du site." },
      { icon: <ScrollText size={16} />, title: "Changelogs", description: "Publication des notes de mise à jour visibles par les utilisateurs." },
    ],
  },
];

const FeaturesPage = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background pb-12">
      <div className="px-4 py-6 max-w-2xl mx-auto">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="mb-4">
          <ArrowLeft size={20} />
        </Button>

        <h1 className="font-display text-2xl font-bold neon-text mb-2">
          Nos Fonctionnalités
        </h1>
        <p className="text-muted-foreground text-sm mb-8">
          Découvrez tout ce que notre plateforme a à offrir.
        </p>

        <div className="space-y-8">
          {sections.map((section) => (
            <div key={section.title}>
              <div className="flex items-center gap-2 mb-4">
                {section.icon}
                <h2 className="text-base font-semibold text-foreground">{section.title}</h2>
              </div>
              <div className="space-y-2">
                {section.features.map((feature) => (
                  <div
                    key={feature.title}
                    className="flex items-start gap-3 p-3 rounded-xl bg-card card-neon-border"
                  >
                    <div className="mt-0.5 text-primary shrink-0">{feature.icon}</div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{feature.title}</p>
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
