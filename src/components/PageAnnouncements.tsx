import AnnouncementMarquee from "@/components/AnnouncementMarquee";
import type { HomeAnnouncement } from "@/components/AdminHomePageConfig";

interface Props {
  items?: { id: string; text: string; enabled: boolean }[];
  bgColor?: string | null;
  textColor?: string | null;
}

/**
 * Bandeau d'annonces défilantes propre à chaque page (Page Builder).
 * Les annonces sont stockées dans le bloc lui-même — indépendantes de la page d'accueil.
 */
const PageAnnouncements = ({ items = [], bgColor, textColor }: Props) => {
  const normalized: HomeAnnouncement[] = items
    .filter((a) => a && typeof a.text === "string" && a.text.trim())
    .map((a) => ({ id: a.id, text: a.text, enabled: a.enabled !== false }));

  return <AnnouncementMarquee items={normalized} bgColor={bgColor} textColor={textColor} />;
};

export default PageAnnouncements;
