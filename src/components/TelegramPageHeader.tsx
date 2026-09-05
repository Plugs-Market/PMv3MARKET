import { ReactNode } from "react";
import { useTelegram } from "@/hooks/useTelegram";

/**
 * En-tête de page adaptatif Mini App Telegram.
 *
 * Hors Telegram : retourne null (la page garde son en-tête classique avec son
 * propre bouton retour).
 *
 * En Mini App Telegram : le titre remonte dans la bande des contrôles natifs
 * (bouton « Retour » Telegram à gauche, boutons d'action à droite). L'en-tête
 * compense le padding-top du body (--tg-inset-top) via une marge négative,
 * ce qui supprime l'espace vide au-dessus du titre. Le bouton retour interne
 * de la page doit être masqué par l'appelant (redondant avec le natif).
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
      className={`${sticky ? "sticky top-0 z-[1100] app-top-bar" : ""} border-b border-border/50 flex items-center gap-2`}
      style={{
        marginTop: "calc(-1 * var(--tg-inset-top, 0px))",
        height: "var(--tg-inset-top, 88px)",
        paddingTop: "var(--tg-safe-top, 0px)",
        // Espace réservé au bouton natif « Retour » (~110px) + 10px de marge
        paddingLeft: 120,
        // Espace réservé aux boutons natifs « ⌄ … »
        paddingRight: 96,
      }}
    >
      {icon}
      <h1 className="font-display text-base font-bold neon-text truncate flex-1 min-w-0">
        {title}
      </h1>
      {right}
    </div>
  );
};

export default TelegramPageHeader;
