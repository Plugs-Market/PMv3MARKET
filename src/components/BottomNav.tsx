import { useState } from "react";
import { Home, Star, HelpCircle, User, ShoppingCart } from "lucide-react";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import CartDrawer from "@/components/CartDrawer";

type Tab = "menu" | "reviews" | "faq" | "contact";

interface BottomNavProps {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}

const BottomNav = ({ activeTab, onTabChange }: BottomNavProps) => {
  const { count } = useCart();
  const { user } = useAuth();
  const [cartOpen, setCartOpen] = useState(false);

  const tabs: { id: Tab; label: string; icon: typeof Home }[] = [
    { id: "menu", label: "Home", icon: Home },
    { id: "reviews", label: "Avis", icon: Star },
    { id: "faq", label: "Infos", icon: HelpCircle },
    { id: "contact", label: "Profil", icon: User },
  ];

  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-[1200] h-24 px-4 pt-4 pointer-events-auto">
        <div className="max-w-xs mx-auto rounded-full bg-card/85 backdrop-blur-xl card-neon-border neon-glow">
          <div className="flex justify-around items-center h-12">
            {tabs.map(({ id, icon: Icon }) => (
              <button
                key={id}
                onClick={() => onTabChange(id)}
                className={`p-2.5 rounded-full transition-all duration-300 ${
                  activeTab === id
                    ? "text-primary neon-shadow bg-primary/10"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon size={20} />
              </button>
            ))}
            {/* Cart button - only shown when logged in */}
            {user && (
              <button
                onClick={() => setCartOpen(true)}
                className="relative p-2.5 rounded-full transition-all duration-300 text-muted-foreground hover:text-foreground"
              >
                <div className="relative">
                  <ShoppingCart size={20} />
                  {count > 0 && (
                    <span className="absolute -top-2 -right-2.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[9px] font-bold">
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </div>
              </button>
            )}
          </div>
        </div>
      </nav>

      <CartDrawer open={cartOpen} onOpenChange={setCartOpen} />
    </>
  );
};

export default BottomNav;
