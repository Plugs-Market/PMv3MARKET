import { Check, Palette } from "lucide-react";
import { useSkin } from "./SkinProvider";
import { SKINS, SkinId } from "./registry";

const SkinSelector = () => {
  const { skin, setSkin } = useSkin();

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-1 flex items-center gap-2">
        <Palette size={14} /> Apparence
      </h3>
      <div className="grid grid-cols-2 gap-3">
        {(Object.values(SKINS)).map((s) => {
          const active = skin === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSkin(s.id as SkinId)}
              className={`relative p-3 rounded-xl bg-card card-neon-border text-left transition-all hover:scale-[1.02] ${
                active ? "ring-2 ring-primary" : ""
              }`}
            >
              {active && (
                <span className="absolute top-2 right-2 h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
                  <Check size={12} />
                </span>
              )}
              <div className="flex gap-1 mb-2">
                {s.swatches.map((c, i) => (
                  <span
                    key={i}
                    className="w-5 h-5 rounded-md"
                    style={{ background: c, border: "1px solid rgba(0,0,0,0.08)" }}
                  />
                ))}
              </div>
              <p className="text-sm font-semibold text-foreground">{s.name}</p>
              <p className="text-[10px] text-muted-foreground leading-snug mt-1">
                {s.description}
              </p>
            </button>
          );
        })}
      </div>
      <p className="text-[10px] text-muted-foreground px-1">
        Le thème est appliqué immédiatement et synchronisé sur votre compte.
      </p>
    </div>
  );
};

export default SkinSelector;
