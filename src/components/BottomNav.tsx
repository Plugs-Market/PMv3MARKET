import { Home, Star, HelpCircle, User, MessageCircle } from "lucide-react";
import { useNavigate } from "react-router-dom";

type Tab = "menu" | "reviews" | "faq" | "contact" | "chat";

interface BottomNavProps {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}

const BottomNav = ({ activeTab, onTabChange }: BottomNavProps) => {
  const navigate = useNavigate();

  const tabs: { id: Tab; label: string; icon: typeof Home }[] = [
    { id: "menu", label: "Home", icon: Home },
    { id: "reviews", label: "Avis", icon: Star },
    { id: "chat", label: "Tchat", icon: MessageCircle },
    { id: "faq", label: "Infos", icon: HelpCircle },
    { id: "contact", label: "Profil", icon: User },
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-[1200] h-24 px-4 pt-4 pointer-events-auto">
      <div className="max-w-xs mx-auto rounded-full bg-card/85 backdrop-blur-xl card-neon-border neon-glow">
        <div className="flex justify-around items-center h-12">
          {tabs.map(({ id, icon: Icon }) => (
            <button
              key={id}
              onClick={() => {
              if (id === "chat") { navigate("/chat"); return; }
                if (id === "faq") { navigate("/infos"); return; }
                onTabChange(id);
              }}
              className={`p-2.5 rounded-full transition-all duration-300 ${
                activeTab === id
                  ? "text-primary neon-shadow bg-primary/10"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon size={20} />
            </button>
          ))}
        </div>
      </div>
    </nav>
  );
};

export default BottomNav;
