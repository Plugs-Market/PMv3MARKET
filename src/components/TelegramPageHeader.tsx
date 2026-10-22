import { ReactNode } from "react";
import { useTelegram } from "@/hooks/useTelegram";

/**
 * En-tête de page adaptatif Mini App Telegram.
 *
 * Hors Telegram : retourne null (la page garde son en-tête classique avec son
 * propre bouton retour).
 *
 * En Mini App Telegram : la ligne reste SOUS les contrôles natifs, dans
 * l'espace déjà protégé par le body. Le retour natif remplace la flèche interne.
 */
const TelegramPageHeader = ({
  title,
  icon,
  right,
  sticky = false,
}: {
  title: ReactNode;
  icon?: ReactNode;
  right?: ReactNode;
  sticky?: boolean;
}) => {
  const { isTelegram } = useTelegram();
  if (!isTelegram) return null;

  return (
    <div
      className={`${sticky ? "sticky top-[var(--app-safe-top)] z-[1100] app-top-bar" : ""} min-h-14 w-full border-b border-border/50 flex items-center gap-2 px-4 py-3`}
    >
      {icon}
      <h1 className="font-display text-base font-bold neon-text truncate flex-1 min-w-0">
        {title}
      </h1>
      {right && <div className="shrink-0 flex items-center gap-2">{right}</div>}
    </div>
  );
};

export default TelegramPageHeader;
