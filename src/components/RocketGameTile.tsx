import { useEffect, useState } from "react";
import { ChevronRight, Flame, Rocket } from "lucide-react";
import rocketArt from "@/assets/rocket-tile.png";

type Props = {
  label: string;
  description?: string | null;
  onClick: () => void;
  /** Jeu non activé dans la boutique : vignette visible mais non cliquable. */
  disabled?: boolean;
};

/** Positions des pastilles de multiplicateurs flottantes (zone décorative haute, en %). */
const CHIP_SLOTS = [
  { left: 58, top: 10, delay: 0, scale: 1 },
  { left: 24, top: 22, delay: 0.9, scale: 0.88 },
  { left: 70, top: 32, delay: 1.6, scale: 0.94 },
  { left: 42, top: 42, delay: 2.3, scale: 0.8 },
];

const randomMult = (min: number, max: number) => (min + Math.random() * (max - min)).toFixed(2);

/**
 * Vignette animée du mini-jeu Rocket : bandeau bleu lumineux, fusée qui flotte,
 * pastilles de multiplicateurs qui montent en fondu et reflet qui balaie la carte.
 */
const RocketGameTile = ({ label, description, onClick, disabled = false }: Props) => {
  const [chips, setChips] = useState<string[]>(() => [randomMult(1.05, 1.6), randomMult(1.6, 2.6), randomMult(2.2, 4.5), randomMult(1.1, 2)]);

  useEffect(() => {
    const id = setInterval(() => {
      setChips((prev) => {
        const next = [...prev];
        const i = Math.floor(Math.random() * next.length);
        next[i] = randomMult(1.05, 5.5);
        return next;
      });
    }, 2200);
    return () => clearInterval(id);
  }, []);

  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={`rocket-tile group relative block w-full overflow-hidden rounded-2xl text-left ${
        disabled ? "cursor-default opacity-70" : ""
      }`}
      aria-label={disabled ? `${label} : bientôt disponible` : `Ouvrir le mini-jeu ${label}`}
    >
      {/* Ciel bleu dégradé */}
      <div className="absolute inset-0 bg-[linear-gradient(135deg,hsl(205_100%_62%),hsl(215_95%_48%)_45%,hsl(230_85%_32%))]" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_82%_18%,hsl(190_100%_75%/0.55),transparent_58%)]" />
      <div className="rocket-tile__sheen absolute inset-0" />

      {/* Zone décorative haute : pastilles + fusée, jamais au-dessus du texte */}
      <div className="relative h-28 w-full">
        {/* Pastilles de multiplicateurs */}
        {CHIP_SLOTS.map((slot, i) => (
          <span
            key={i}
            className="rocket-chip absolute inline-flex items-center rounded-md bg-[hsl(145_70%_45%)] px-2 py-0.5 text-[11px] font-bold text-white shadow-lg"
            style={{
              left: `${slot.left}%`,
              top: `${slot.top}%`,
              transform: `scale(${slot.scale})`,
              animationDelay: `${slot.delay}s`,
            }}
          >
            x{chips[i]}
          </span>
        ))}

        {/* Fusée */}
        <img
          src={rocketArt}
          alt=""
          aria-hidden="true"
          loading="lazy"
          width={816}
          height={816}
          className="rocket-tile__ship pointer-events-none absolute -top-3 right-2 h-28 w-28 object-contain drop-shadow-[0_8px_24px_hsl(215_90%_20%/0.6)]"
        />
      </div>

      {/* Contenu */}
      <div className="relative p-4 pt-0">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[hsl(215_95%_40%)]">
          {disabled ? "Bientôt disponible" : (<><Flame size={11} className="text-[hsl(20_95%_55%)]" /> Hot</>)}
        </span>
        <span className="mt-2 flex items-center gap-2">
          <Rocket className="text-white" size={24} />
          <span className="font-display text-2xl font-extrabold uppercase tracking-wide text-white drop-shadow-[0_2px_8px_hsl(220_90%_20%/0.7)]">
            {label}
          </span>
          {disabled ? null : <ChevronRight className="ml-auto text-white/80" size={20} />}
        </span>
        <span className="mt-1 block text-sm text-white/85">
          {disabled ? "Ce jeu n'est pas encore activé sur cette boutique" : description}
        </span>
      </div>
    </button>
  );
};

export default RocketGameTile;
