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

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-[1200] h-[calc(6rem+env(safe-area-inset-bottom,0px))] px-4 pt-4 pointer-events-none"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div
        aria-hidden
        className="app-bottom-nav-scrim fixed inset-x-0 bottom-0 z-0 h-[calc(10rem+env(safe-area-inset-bottom,0px))] pointer-events-none"
      />
      <div className="relative z-10 max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow pointer-events-auto">
        <div className="flex justify-around items-center h-12">
          {tabs.map(({ id, icon: Icon }) => {
            const isChat = id === "chat";
            const showBadge = isChat && mentionCount > 0;
            return (
              <button
                key={id}
                onClick={() => {
                  if (id === "chat") { navigate("/chat"); return; }
                  if (id === "faq") { navigate("/infos"); return; }
                  onTabChange(id);
                }}
                className={`relative p-2.5 rounded-full transition-all duration-300 ${
                  activeTab === id
                    ? "text-primary neon-shadow bg-primary/10"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon size={20} />
                {showBadge && (
                  <span
                    className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center shadow-lg ring-2 ring-card"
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
