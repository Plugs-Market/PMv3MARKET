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

  const radiusFor = (index: number) => {
    if (index === 0) return "rounded-l-full";
    if (index === tabs.length - 1) return "rounded-r-full";
    return "rounded-none";
  };

  return (
    <nav className="fixed bottom-6 left-4 right-4 z-50">
      <div className="max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow p-0.5">
        <div className="flex items-stretch h-11 overflow-hidden rounded-full">
          {tabs.flatMap(({ id, icon: Icon }, index) => {
            const isChat = id === "chat";
            const showBadge = isChat && mentionCount > 0;
            const isActive = activeTab === id;
            const elements = [
              <button
                key={id}
                onClick={() => {
                  if (id === "chat") { navigate("/chat"); return; }
                  if (id === "faq") { navigate("/infos"); return; }
                  onTabChange(id);
                }}
                className={`relative flex-1 flex items-center justify-center ${radiusFor(index)} transition-all duration-300 active:scale-95 ${
                  isActive
                    ? "text-primary bg-primary/10 shadow-[inset_0_0_16px_rgba(0,0,0,0.25)] ring-1 ring-inset ring-primary/30"
                    : "text-muted-foreground hover:text-foreground hover:bg-gradient-to-t hover:from-muted/80 hover:to-transparent"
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
            ];
            if (index < tabs.length - 1) {
              elements.push(<div key={`sep-${id}`} className="w-px self-stretch bg-border/60" />);
            }
            return elements;
          })}
        </div>
      </div>
    </nav>
  );
};

export default BottomNav;
