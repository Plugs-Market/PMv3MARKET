import { ArrowLeft, Gamepad2, Rocket, Sparkles, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@/lib/router-compat";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { rocketGameQuery } from "@/lib/publicQueries";
import rocketCover from "@/assets/rocket-game-cover.jpg";

const GamesPage = () => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { data: rocketGame } = useQuery(rocketGameQuery());

  return (
    <>
      <TelegramPageHeader title="Mini-jeux" icon={<Gamepad2 className="text-primary shrink-0" size={18} />} />
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        {!isTelegram && (
          <div className="flex items-center gap-3 mb-6">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Gamepad2 className="text-primary" size={24} />
            <h1 className="font-display text-2xl font-bold neon-text flex-1">Mini-jeux</h1>
          </div>
        )}

        <p className="text-sm text-muted-foreground mb-5">
          Jouez avec votre solde boutique : les gains sont recrédités directement sur votre compte.
        </p>

        {rocketGame?.enabled ? (
          <button
            onClick={() => navigate("/rocket")}
            className="group relative w-full overflow-hidden rounded-2xl card-neon-border text-left transition-shadow hover:neon-glow"
          >
            <img
              src={rocketCover}
              alt="Fusée lumineuse traversant une nébuleuse violette"
              loading="lazy"
              width={1280}
              height={640}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-background/10" />
            <div className="relative p-5 pt-28">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-primary">
                <Sparkles size={11} /> Provably fair
              </span>
              <span className="mt-3 flex items-center gap-2">
                <Rocket className="text-primary" size={22} />
                <span className="font-display text-xl font-bold text-foreground">{rocketGame.label}</span>
                <ChevronRight className="ml-auto text-muted-foreground" size={18} />
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">{rocketGame.description}</span>
              <span className="mt-3 block text-[11px] text-muted-foreground/70">
                Mise avec votre solde en euros — encaissez avant l'explosion.
              </span>
            </div>
          </button>
        ) : (
          <div className="rounded-2xl bg-card card-neon-border p-6 text-center">
            <Gamepad2 className="mx-auto text-muted-foreground mb-2" size={28} />
            <p className="text-sm text-muted-foreground">Aucun mini-jeu n'est disponible pour le moment.</p>
          </div>
        )}

        <p className="mt-6 text-center text-[11px] text-muted-foreground/60">
          D'autres mini-jeux arrivent bientôt.
        </p>
      </div>
      <ScrollToTopButton />
    </>
  );
};

export default GamesPage;
