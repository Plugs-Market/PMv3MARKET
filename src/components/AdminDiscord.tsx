import { useState } from "react";
import { ArrowLeft, MessageSquare, Settings, Server, Users, Megaphone, TicketCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import AdminDiscordConfig from "@/components/AdminDiscordConfig";
import AdminDiscordGuilds from "@/components/AdminDiscordGuilds";
import AdminDiscordUsers from "@/components/AdminDiscordUsers";
import AdminDiscordAnnouncements from "@/components/AdminDiscordAnnouncements";
import AdminDiscordTickets from "@/components/AdminDiscordTickets";
import { scrollToPageTop } from "@/lib/scroll";

interface AdminDiscordProps { onBack: () => void; }

const AdminDiscord = ({ onBack }: AdminDiscordProps) => {
  const [section, setSection] = useState<"home" | "config" | "guilds" | "users" | "announcements" | "tickets">("home");
  const go = (s: typeof section) => { setSection(s); scrollToPageTop(); };

  const widgets: WidgetItem[] = [
    { id: "config", label: "Configuration", description: "Token & tutoriel d'installation", icon: Settings, onClick: () => go("config") },
    { id: "guilds", label: "Serveurs", description: "Liste des serveurs où le bot est présent", icon: Server, onClick: () => go("guilds") },
    { id: "users", label: "Utilisateurs", description: "Liens de vérification & backup membres", icon: Users, onClick: () => go("users") },
    { id: "announcements", label: "Annonces", description: "Messages, embeds & envois programmés", icon: Megaphone, onClick: () => go("announcements") },
    { id: "tickets", label: "Tickets", description: "Panneaux de tickets support & transcriptions", icon: TicketCheck, onClick: () => go("tickets") },
  ];

  if (section === "config") return <AdminDiscordConfig onBack={() => go("home")} />;
  if (section === "guilds") return <AdminDiscordGuilds onBack={() => go("home")} />;
  if (section === "users") return <AdminDiscordUsers onBack={() => go("home")} />;
  if (section === "announcements") return <AdminDiscordAnnouncements onBack={() => go("home")} />;
  if (section === "tickets") return <AdminDiscordTickets onBack={() => go("home")} />;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <MessageSquare className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Bot Discord</h2>
      </div>
      <DraggableWidgetGrid items={widgets} storageKey="admin_discord_order" />
    </div>
  );
};

export default AdminDiscord;
