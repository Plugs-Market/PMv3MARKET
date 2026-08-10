import { Shield, MessageSquare, FolderOpen, Newspaper } from "lucide-react";
import { Users, Store, Globe, Wrench } from "lucide-react";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import { AdminLicenseAnnouncements } from "@/components/AdminLicenseGate";

interface AdminDashboardProps {
  onNavigate?: (tab: string) => void;
}

const AdminDashboard = ({ onNavigate }: AdminDashboardProps) => {
  const widgets: WidgetItem[] = [
    {
      id: "users",
      label: "Utilisateurs",
      description: "Gérer les comptes inscrits",
      icon: Users,
      onClick: () => onNavigate?.("users"),
    },
    {
      id: "shop",
      label: "Boutique",
      description: "Produits, menus & catégories",
      icon: Store,
      onClick: () => onNavigate?.("shop"),
    },
    {
      id: "website",
      label: "Website",
      description: "Personnaliser le site web",
      icon: Globe,
      onClick: () => onNavigate?.("website"),
    },
    {
      id: "tools",
      label: "Outils",
      description: "Outils de gestion du site",
      icon: Wrench,
      onClick: () => onNavigate?.("tools"),
    },
    {
      id: "chat",
      label: "Tchat Groupe",
      description: "Gérer le tchat communautaire",
      icon: MessageSquare,
      onClick: () => onNavigate?.("chat"),
    },
    {
      id: "medias",
      label: "Médias",
      description: "Photos & vidéos du cloud",
      icon: FolderOpen,
      onClick: () => onNavigate?.("medias"),
    },
    {
      id: "blog",
      label: "Forums & Blogs",
      description: "Articles, catégories & commentaires",
      icon: Newspaper,
      onClick: () => onNavigate?.("blog"),
    },
  ];

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Shield className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Dashboard Admin</h2>
      </div>

      <AdminLicenseAnnouncements />
      <DraggableWidgetGrid items={widgets} storageKey="admin_dashboard_order" />
    </div>
  );
};

export default AdminDashboard;
