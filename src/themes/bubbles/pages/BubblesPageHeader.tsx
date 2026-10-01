import { ArrowLeft } from "lucide-react";
import { useNavigate } from "@/lib/router-compat";
import { useTelegram } from "@/hooks/useTelegram";
import { isBubblesPreviewPath } from "../preview";

/** En-tête commun des pages du menu Bulles (Avis, Blog, Infos) : retour Boutique + titre à gauche. */
export default function BubblesPageHeader({ title, inline = false }: { title: string; inline?: boolean }) {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  if (isTelegram) return inline ? <h2 className="font-display text-2xl font-bold neon-text">{title}</h2> : null;
  const back = () => navigate(isBubblesPreviewPath(window.location.pathname) ? "/accueil-v2" : "/");
  return (
    <div className={inline ? "flex items-center gap-3 min-w-0" : "flex items-center gap-3 px-4 pt-6 pb-2 max-w-2xl mx-auto w-full"}>
      <button type="button" onClick={back} aria-label="Retour à la boutique" className="hs-page-back">
        <ArrowLeft size={20} />
      </button>
      <h1 className="font-display text-2xl font-bold neon-text text-left truncate">{title}</h1>
    </div>
  );
}
