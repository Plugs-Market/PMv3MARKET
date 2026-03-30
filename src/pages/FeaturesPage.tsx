import { ArrowLeft, ShoppingBag, Star, HelpCircle, User, Wallet, ShoppingCart, MessageCircle, Settings, Key, LayoutDashboard, Users, Store, Bot, Globe, BarChart3, Shield, Send, FileText, Bell, Lock, Sparkles, Puzzle } from "lucide-react";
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
      { icon: <Store size={16} />, title: "Catalogue dynamique", description: "Parcourez les produits classés par catégories et sous-catégories avec filtrage instantané." },
      { icon: <Sparkles size={16} />, title: "Fiches produit détaillées", description: "Descriptions enrichies (BBCode), images, vidéos et variantes de prix pour chaque produit." },
      { icon: <ShoppingCart size={16} />, title: "Panier persistant", description: "Ajoutez des articles à votre panier, il est sauvegardé automatiquement entre vos sessions." },
      { icon: <Star size={16} />, title: "Avis & Notes", description: "Consultez et laissez des avis sur les produits avec possibilité de rester anonyme." },
      { icon: <FileText size={16} />, title: "Coupons de réduction", description: "Appliquez des codes promo (pourcentage ou montant fixe) sur vos commandes." },
      { icon: <Send size={16} />, title: "Méthodes de livraison", description: "Choisissez parmi plusieurs options de livraison avec formulaires personnalisés." },
    ],
  },
  {
    title: "Compte & Sécurité",
    icon: <User size={18} className="text-primary" />,
    features: [
      { icon: <Key size={16} />, title: "Phrase de récupération", description: "Inscription sécurisée avec une phrase secrète de 16 mots pour la récupération de compte." },
      { icon: <Wallet size={16} />, title: "Portefeuille intégré", description: "Rechargez votre solde en Bitcoin et suivez vos transactions et factures." },
      { icon: <Settings size={16} />, title: "Paramètres du compte", description: "Gérez votre pseudonyme, consultez votre grade et changez votre mot de passe." },
      { icon: <Lock size={16} />, title: "Sécurité renforcée", description: "Chiffrement AES-256-GCM, protection anti brute-force, rate-limiting et sessions sécurisées." },
    ],
  },
  {
    title: "Commandes & Support",
    icon: <ShoppingBag size={18} className="text-primary" />,
    features: [
      { icon: <FileText size={16} />, title: "Suivi des commandes", description: "Consultez l'historique et le statut de toutes vos commandes avec détail des articles." },
      { icon: <MessageCircle size={16} />, title: "Tickets de support", description: "Ouvrez un ticket lié à une commande et échangez directement avec l'équipe (chiffré)." },
      { icon: <HelpCircle size={16} />, title: "FAQ dynamique", description: "Trouvez rapidement les réponses aux questions les plus fréquentes." },
      { icon: <Shield size={16} />, title: "Protection double paiement", description: "Sécurité anti double-clic empêchant tout débit accidentel lors du paiement." },
    ],
  },
  {
    title: "Telegram",
    icon: <Send size={18} className="text-primary" />,
    features: [
      { icon: <Bot size={16} />, title: "Bot Telegram intégré", description: "Accédez à la boutique directement depuis Telegram via notre Mini App." },
      { icon: <Bell size={16} />, title: "Annonces & Notifications", description: "Recevez les annonces et mises à jour via le bot Telegram (broadcast groupé)." },
      { icon: <Shield size={16} />, title: "Captcha anti-spam", description: "Système de vérification avec image générée pour protéger la communauté." },
      { icon: <Users size={16} />, title: "Gestion communauté", description: "Suivi des interactions, compteur de messages et système de ban temporaire/permanent." },
    ],
  },
  {
    title: "Plugins & API Développeur",
    icon: <Puzzle size={18} className="text-primary" />,
    features: [
      { icon: <Puzzle size={16} />, title: "Système de plugins", description: "Registre de plugins avec activation/désactivation et configuration personnalisée." },
      { icon: <Globe size={16} />, title: "Webhooks signés", description: "Abonnez-vous aux événements (commande, inscription, connexion) avec signature HMAC-SHA256." },
      { icon: <Key size={16} />, title: "Clés API développeur", description: "Générez des clés API avec permissions granulaires pour intégrer des services externes." },
      { icon: <FileText size={16} />, title: "Documentation API", description: "Téléchargez un fichier Markdown complet pour développer vos propres plugins." },
    ],
  },
  {
    title: "Administration",
    icon: <LayoutDashboard size={18} className="text-primary" />,
    features: [
      { icon: <LayoutDashboard size={16} />, title: "Dashboard complet", description: "Vue d'ensemble avec widgets réorganisables et accès rapide à toutes les sections." },
      { icon: <Users size={16} />, title: "Gestion des utilisateurs", description: "Consultez la liste des membres, modifiez les grades et gérez les comptes." },
      { icon: <Store size={16} />, title: "Gestion de la boutique", description: "Ajoutez, modifiez et organisez les produits, catégories, sous-catégories et variantes." },
      { icon: <BarChart3 size={16} />, title: "Statistiques avancées", description: "Analysez les performances avec des graphiques détaillés." },
      { icon: <Bot size={16} />, title: "Gestion Telegram", description: "Configurez le bot, gérez les utilisateurs Telegram et envoyez des annonces." },
      { icon: <Globe size={16} />, title: "Personnalisation du site", description: "Modifiez le titre, le slogan et la bannière du site en temps réel." },
      { icon: <Wallet size={16} />, title: "Portefeuille Bitcoin", description: "Gérez le wallet principal, consultez les transactions et recharges." },
      { icon: <MessageCircle size={16} />, title: "Support & Tickets", description: "Répondez aux tickets de support et gérez les demandes clients." },
      { icon: <HelpCircle size={16} />, title: "Gestion de la FAQ", description: "Ajoutez, modifiez et réorganisez les questions fréquentes." },
      { icon: <Puzzle size={16} />, title: "Plugins & API", description: "Gérez les plugins, webhooks, clés API et téléchargez la documentation développeur." },
      { icon: <Shield size={16} />, title: "Mode Demo Admin", description: "Accès en lecture seule au panel pour découvrir les fonctionnalités sans risque." },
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
