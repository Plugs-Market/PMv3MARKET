import { useEffect } from "react";
import { ArrowLeft, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { scrollToPageTop } from "@/lib/scroll";

const ReferralsPage = () => {
  const navigate = useNavigate();

  useEffect(() => {
    scrollToPageTop();
  }, []);

  const handleBack = () => {
    navigate("/?tab=contact");
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={handleBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <h2 className="font-display text-2xl font-bold neon-text">Parrainages</h2>
      </div>

      <div className="flex flex-col items-center justify-center gap-6 py-20">
        <div className="w-20 h-20 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
          <Users className="text-primary" size={36} />
        </div>
        <p className="text-muted-foreground text-center text-sm max-w-xs">
          Le système de parrainage arrive bientôt. Revenez plus tard !
        </p>
      </div>
    </div>
  );
};

export default ReferralsPage;
