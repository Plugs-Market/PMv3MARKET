import { Home, Star, HelpCircle, User, MessageCircle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useChatMentions } from "@/hooks/useChatMentions";

type Tab = "menu" | "reviews" | "faq" | "contact" | "chat";

interface BottomNavProps {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}

const BottomNav = ({ activeTab, onTabChange }: BottomNavProps) => {
  const navigate = useNavigate();
  const mentionCount = useChatMentions();

  const tabs: { id: Tab; label: string; icon: typeof Home }[] = [
    { id: "menu", label: "Home", icon: Home },
    { id: "reviews", label: "Avis", icon: Star },
    { id: "chat", label: "Tchat", icon: MessageCircle },
    { id: "faq", label: "Infos", icon: HelpCircle },
    { id: "contact", label: "Profil", icon: User },
  ];

  const ACTIVE_BG =
    "radial-gradient(120% 130% at 50% 110%, hsl(var(--primary) / 0.35) 0%, hsl(var(--primary) / 0.16) 45%, transparent 78%)";
  const HOVER_BG =
    "radial-gradient(120% 130% at 50% 110%, hsl(var(--foreground) / 0.12) 0%, hsl(var(--foreground) / 0.05) 45%, transparent 78%)";

  return (
    <nav className="fixed bottom-6 left-4 right-4 z-50">
      <div className="max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow p-0.5">
        <div className="flex items-stretch h-11 overflow-hidden rounded-full">
          {tabs.map(({ id, icon: Icon }) => {
            const isChat = id === "chat";
            const showBadge = isChat && mentionCount > 0;
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => {
                  if (id === "chat") { navigate("/chat"); return; }
                  if (id === "faq") { navigate("/infos"); return; }
                  onTabChange(id);
                }}
                style={{ backgroundImage: isActive ? ACTIVE_BG : undefined }}
                onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.backgroundImage = HOVER_BG; }}
                onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.backgroundImage = ""; }}
                className={`relative flex-1 flex items-center justify-center rounded-full transition-[color,transform,background-image] duration-500 ease-out active:scale-95 ${
                  isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon size={20} />
                {showBadge && (
                  <span
                    className="absolute top-1 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center shadow-lg ring-2 ring-card"
                    aria-label={`${mentionCount} nouveau${mentionCount > 1 ? "x" : ""} message${mentionCount > 1 ? "s" : ""}`}
                  >
                    {mentionCount > 99 ? "99+" : mentionCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};


export default BottomNav;
