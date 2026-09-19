import { resolvePageLink, safePageUrl } from "@/lib/pageLinks";
import { markdownUser } from "@/lib/markdownUser";
import PageHomeSection, { type HomeSectionId } from "@/components/PageHomeSection";
import PageNavBar from "@/components/PageNavBar";
import PageImageGallery from "@/components/PageImageGallery";
import HeroBanner from "@/components/HeroBanner";
import PageAnnouncements from "@/components/PageAnnouncements";

export type PageBlockType =
  | "heading" | "text" | "image" | "button" | "divider" | "spacer"
  | "categories" | "best_sellers" | "new_products" | "reviews" | "promos" | "blog"
  | "nav_bar" | "hero_banner" | "announcements";

export interface PageBlock {
  id: string;
  type: PageBlockType;
  text: string;
  url: string;
  level: number;
  align: "left" | "center" | "right";
  size: number;
  images?: string[];
  buttons?: { label: string; url: string }[];
  announcements?: { id: string; text: string; enabled: boolean }[];
  items?: string[];
  productIds?: string[];
  bgColor?: string | null;
  textColor?: string | null;
  sectionTitle?: string;
  sectionIcon?: string;
}

export interface CustomPage {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  blocks: PageBlock[];
  is_published: boolean;
  show_in_nav: boolean;
  sort_order: number;
}

export const PAGE_BLOCK_TYPES: PageBlockType[] = [
  "heading", "text", "image", "button", "divider", "spacer",
  "categories", "best_sellers", "new_products", "reviews", "promos", "blog",
  "nav_bar", "hero_banner", "announcements",
];

export const HOME_SECTION_TYPES: PageBlockType[] = [
  "categories", "best_sellers", "new_products", "reviews", "promos", "blog",
];

const isSectionBlock = (t: PageBlockType) => HOME_SECTION_TYPES.includes(t);

const HEADER_TYPES: PageBlockType[] = ["hero_banner", "announcements"];
const isHeaderBlock = (t: PageBlockType) => HEADER_TYPES.includes(t);

/** Hero + annonces toujours en tête, Nav-Bar toujours en dernier. */
const sortNavBarLast = (blocks: PageBlock[]): PageBlock[] => {
  const hero = blocks.filter((b) => b.type === "hero_banner");
  const ann = blocks.filter((b) => b.type === "announcements");
  const navBars = blocks.filter((b) => b.type === "nav_bar");
  const others = blocks.filter((b) => !isHeaderBlock(b.type) && b.type !== "nav_bar");
  return [...hero, ...ann, ...others, ...navBars];
};

export const normalizePageBlocks = (raw: unknown): PageBlock[] => {
  if (!Array.isArray(raw)) return [];
  return sortNavBarLast(
    raw
      .filter((b: any) => b && PAGE_BLOCK_TYPES.includes(b.type as PageBlockType))
      .map((b: any) => ({
        id: String(b.id ?? crypto.randomUUID?.() ?? Math.random()),
        type: b.type as PageBlockType,
        text: String(b.text ?? ""),
        url: String(b.url ?? ""),
        level: Number(b.level) || 2,
        align: (["left", "center", "right"].includes(b.align) ? b.align : "left") as PageBlock["align"],
        size: Number(b.size) || 24,
        images: Array.isArray(b.images) ? b.images.map((u: unknown) => String(u)).filter(Boolean) : (b.url ? [String(b.url)] : []),
        buttons: Array.isArray(b.buttons) && b.buttons.length > 0
          ? b.buttons.map((x: any) => ({ label: String(x?.label ?? ""), url: String(x?.url ?? "") }))
          : (b.type === "button" ? [{ label: String(b.text ?? ""), url: String(b.url ?? "") }] : []),
        announcements: Array.isArray(b.announcements)
          ? b.announcements
              .filter((a: any) => a && typeof a.text === "string")
              .map((a: any) => ({
                id: String(a.id ?? crypto.randomUUID?.() ?? Math.random()),
                text: String(a.text).slice(0, 500),
                enabled: a.enabled !== false,
              }))
          : [],
        items: Array.isArray(b.items) ? b.items.map((v: unknown) => String(v)).filter(Boolean) : [],
        productIds: Array.isArray(b.productIds) ? b.productIds.map((v: unknown) => String(v)).filter(Boolean) : [],
        bgColor: b.bgColor ? String(b.bgColor) : null,
        textColor: b.textColor ? String(b.textColor) : null,
      }))
  );
};

export const PageBlockRenderer = ({ block, preview }: { block: PageBlock; preview?: boolean }) => {
  if (block.type === "nav_bar") return <PageNavBar menuId={block.url} preview={preview} />;
  if (block.type === "hero_banner") return <div className="-mx-4 sm:-mx-4"><HeroBanner /></div>;
  if (block.type === "announcements") return (
    <div className="-mx-4 sm:-mx-4">
      <PageAnnouncements items={block.announcements ?? []} bgColor={block.bgColor} textColor={block.textColor} />
    </div>
  );
  const alignClass = block.align === "center" ? "text-center" : block.align === "right" ? "text-right" : "text-left";

  if (isSectionBlock(block.type)) {
    return (
      <PageHomeSection
        sectionId={block.type as HomeSectionId}
        limit={Math.max(1, Math.min(50, block.size || 12))}
        categoryIds={block.items ?? []}
        productIds={block.productIds ?? []}
        titleOverride={block.sectionTitle}
        iconOverride={block.sectionIcon}
      />
    );
  }
  if (block.type === "divider") return <hr className="border-border/60" />;

  if (block.type === "spacer") return <div style={{ height: block.size }} />;
  if (block.type === "heading") {
    const Tag = (block.level === 1 ? "h1" : block.level === 2 ? "h2" : "h3") as any;
    const size = block.level === 1 ? "text-2xl neon-text" : block.level === 2 ? "text-xl" : "text-base";
    return <Tag className={`font-display font-bold text-foreground ${size} ${alignClass}`}>{block.text}</Tag>;
  }
  if (block.type === "text") {
    return (
      <div className={`text-sm text-muted-foreground leading-relaxed ${alignClass}`}
        dangerouslySetInnerHTML={{ __html: markdownUser(block.text || "") }} />
    );
  }
  if (block.type === "image") {
    const imgs = block.images && block.images.length > 0 ? block.images : (block.url ? [block.url] : []);
    if (imgs.length === 0) return null;
    return <PageImageGallery images={imgs} alt={block.text || ""} align={block.align} />;
  }
  if (block.type === "button") {
    const btns = (block.buttons && block.buttons.length > 0
      ? block.buttons
      : [{ label: block.text, url: block.url }])
      // SECURITY: bloque javascript:/data: et autres schémas dangereux
      .map((b) => ({ ...b, url: safePageUrl(resolvePageLink(b.url)) }))
      .filter((b) => b.url);
    if (btns.length === 0) return null;
    const justify = block.align === "center" ? "justify-center" : block.align === "right" ? "justify-end" : "justify-start";
    return (
      <div className={`flex flex-wrap items-center gap-2 ${justify}`}>
        {btns.map((b, i) => {
          const external = /^https?:\/\//i.test(b.url);
          return (
            <a key={i} href={b.url} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity">
              {b.label || "Ouvrir"}
            </a>
          );
        })}
      </div>
    );
  }

  return null;
};

export default PageBlockRenderer;
