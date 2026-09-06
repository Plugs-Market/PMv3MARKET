import { ChevronRight, Ticket, Trophy } from "lucide-react";

type Props = {
  label?: string;
  description?: string | null;
  onClick: () => void;
};

/** Vignette du mini-jeu Loteries : bandeau doré/violet avec tickets flottants. */
const LotteryGameTile = ({ label = "Loteries", description, onClick }: Props) => (
  <button
    onClick={onClick}
    className="group relative block w-full overflow-hidden rounded-2xl text-left"
    aria-label={`Ouvrir le mini-jeu ${label}`}
  >
    <div className="absolute inset-0 bg-[linear-gradient(135deg,hsl(280_85%_58%),hsl(300_80%_45%)_45%,hsl(265_80%_28%))]" />
    <div className="absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,hsl(45_100%_70%/0.45),transparent_58%)]" />

    <div className="relative h-24 w-full">
      {[
        { left: 12, top: 18, rotate: -14, delay: 0 },
        { left: 44, top: 34, rotate: 8, delay: 0.8 },
        { left: 72, top: 12, rotate: -6, delay: 1.5 },
      ].map((s, i) => (
        <span
          key={i}
          className="absolute inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-bold text-white shadow-lg backdrop-blur-sm"
          style={{ left: `${s.left}%`, top: `${s.top}%`, transform: `rotate(${s.rotate}deg)`, animation: `rocket-chip-float 3.2s ${s.delay}s ease-in-out infinite` }}
        >
          <Ticket size={11} /> #{String(1000 + i * 137)}
        </span>
      ))}
      <Trophy className="absolute right-5 bottom-1 text-[hsl(45_100%_70%)] drop-shadow-[0_0_14px_hsl(45_100%_65%/0.8)]" size={44} />
    </div>

    <div className="relative flex items-center gap-3 px-4 pb-4">
      <div className="flex-1 min-w-0">
        <p className="font-display text-lg font-bold text-white drop-shadow">{label}</p>
        {description && <p className="text-xs text-white/85">{description}</p>}
      </div>
      <ChevronRight className="text-white/80 shrink-0 transition-transform group-hover:translate-x-0.5" size={20} />
    </div>
  </button>
);

export default LotteryGameTile;
