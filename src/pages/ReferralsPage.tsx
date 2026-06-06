import { ArrowLeft, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";

const ReferralsPage = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-8">
        <button
          onClick={() => navigate(-1)}
          className="h-10 w-10 rounded-full flex items-center justify-center bg-card card-neon-border text-primary hover:neon-glow transition-shadow"
          aria-label="Retour"
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="font-display text-2xl font-bold neon-text">Parrainages</h1>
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
