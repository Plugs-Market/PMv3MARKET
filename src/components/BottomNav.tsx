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
    <nav className="fixed bottom-6 left-4 right-4 z-50">
      <div className="max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow p-0.5">
        <div className="flex items-stretch h-11 overflow-hidden rounded-full">
          {tabs.map(({ id, icon: Icon }, index) => {
            const isChat = id === "chat";
            const showBadge = isChat && mentionCount > 0;
            const isActive = activeTab === id;
            const isFirst = index === 0;
            const isLast = index === tabs.length - 1;
            return (
              <button
                key={id}
                onClick={() => {
                  if (id === "chat") { navigate("/chat"); return; }
                  if (id === "faq") { navigate("/infos"); return; }
                  onTabChange(id);
                }}
                className={`relative flex-1 flex items-center justify-center transition-[color,transform] duration-300 ease-out active:scale-95 ${
                  isFirst ? "rounded-l-full" : isLast ? "rounded-r-full" : "rounded-none"
                } ${
                  isActive ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-primary/10 hover:text-foreground"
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
