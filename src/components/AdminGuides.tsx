import { useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Search,
  Clock,
  Tag,
  ChevronRight,
  Calendar,
  Target,
  ListChecks,
  Info,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  Hash,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  CATEGORIES,
  GUIDES,
  type Guide,
  type GuideBlock,
  type GuideCategory,
  type GuidePriority,
  findGuideBySlug,
} from "@/data/adminGuides";

interface AdminGuidesProps {
  onBack: () => void;
}

type View =
  | { type: "home" }
  | { type: "category"; cat: GuideCategory }
  | { type: "article"; slug: string };

const PRIORITY_STYLES: Record<GuidePriority, string> = {
  Essentiel: "bg-destructive/15 text-destructive border-destructive/30",
  Recommandé: "bg-primary/15 text-primary border-primary/30",
  Optionnel: "bg-muted text-muted-foreground border-border",
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

// ---------- BLOCK RENDERER ----------
const Block = ({ block }: { block: GuideBlock }) => {
  switch (block.type) {
    case "paragraph":
      return <p className="text-sm leading-relaxed text-foreground/90">{block.text}</p>;
    case "heading":
      return <h4 className="font-display text-base font-semibold mt-2">{block.text}</h4>;
    case "list":
      return (
        <ul className="space-y-1.5 text-sm text-foreground/90">
          {block.items.map((it, i) => (
            <li key={i} className="flex gap-2">
              <span className="text-primary mt-0.5">›</span>
              <span>{it}</span>
            </li>
          ))}
        </ul>
      );
    case "ordered":
      return (
        <ol className="space-y-2 text-sm text-foreground/90">
          {block.items.map((it, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex-none h-5 w-5 rounded-full bg-primary/15 text-primary text-xs font-semibold flex items-center justify-center">
                {i + 1}
              </span>
              <span className="flex-1">{it}</span>
            </li>
          ))}
        </ol>
      );
    case "checklist":
      return (
        <ul className="space-y-1.5 text-sm">
          {block.items.map((it, i) => (
            <li key={i} className="flex gap-2 items-start">
              <CheckCircle2 size={14} className="text-primary mt-0.5 shrink-0" />
              <span>{it}</span>
            </li>
          ))}
        </ul>
      );
    case "path":
      return (
        <div className="inline-flex items-center gap-2 rounded-md bg-primary/10 border border-primary/20 px-3 py-1.5 text-xs font-mono text-primary">
          📍 {block.label}
        </div>
      );
    case "code":
      return (
        <pre className="text-xs bg-background/60 border rounded-md p-3 overflow-x-auto">
          <code>{block.code}</code>
        </pre>
      );
    case "callout": {
      const map = {
        info: { Icon: Info, cls: "border-primary/30 bg-primary/10 text-primary" },
        warning: {
          Icon: AlertTriangle,
          cls: "border-yellow-500/30 bg-yellow-500/10 text-yellow-500",
        },
        success: {
          Icon: CheckCircle2,
          cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
        },
        danger: {
          Icon: ShieldAlert,
          cls: "border-destructive/30 bg-destructive/10 text-destructive",
        },
      } as const;
      const { Icon, cls } = map[block.variant];
      return (
        <div className={`rounded-lg border p-3 ${cls}`}>
          <div className="flex gap-2 items-start">
            <Icon size={16} className="mt-0.5 shrink-0" />
            <div className="text-sm">
              {block.title && <p className="font-semibold mb-1">{block.title}</p>}
              <p className="opacity-90">{block.text}</p>
            </div>
          </div>
        </div>
      );
    }
  }
};

// ---------- CARDS ----------
const GuideCard = ({
  guide,
  onOpen,
}: {
  guide: Guide;
  onOpen: () => void;
}) => {
  const Icon = guide.icon;
  return (
    <button
      onClick={onOpen}
      className="w-full text-left rounded-xl border bg-card/60 backdrop-blur-sm card-neon-border p-4 hover:bg-card/80 transition-all group"
    >
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-primary/10 p-2.5 text-primary shrink-0">
          <Icon size={20} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h3 className="font-semibold text-sm leading-tight">{guide.title}</h3>
            <Badge
              variant="outline"
              className={`text-[10px] ${PRIORITY_STYLES[guide.priority]}`}
            >
              {guide.priority}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2">
            {guide.excerpt}
          </p>
          <div className="flex items-center gap-3 mt-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <Clock size={11} /> {guide.readingTime}
            </span>
            <span className="flex items-center gap-1">
              <Sparkles size={11} /> {guide.difficulty}
            </span>
          </div>
        </div>
        <ChevronRight
          size={18}
          className="text-muted-foreground group-hover:text-primary shrink-0 mt-1"
        />
      </div>
    </button>
  );
};

const CategoryCard = ({
  cat,
  count,
  onOpen,
}: {
  cat: (typeof CATEGORIES)[number];
  count: number;
  onOpen: () => void;
}) => {
  const Icon = cat.icon;
  return (
    <button
      onClick={onOpen}
      className="text-left rounded-xl border bg-card/60 backdrop-blur-sm card-neon-border p-4 hover:bg-card/80 transition-all group"
    >
      <div className="flex items-center gap-2 mb-2">
        <div className="rounded-lg bg-primary/10 p-2 text-primary">
          <Icon size={18} />
        </div>
        <Badge variant="outline" className="text-[10px] ml-auto">
          {count}
        </Badge>
      </div>
      <p className="font-semibold text-sm">{cat.label}</p>
      <p className="text-xs text-muted-foreground line-clamp-2">
        {cat.description}
      </p>
    </button>
  );
};

// ---------- VIEWS ----------
const HomeView = ({
  search,
  setSearch,
  goCategory,
  goArticle,
}: {
  search: string;
  setSearch: (v: string) => void;
  goCategory: (c: GuideCategory) => void;
  goArticle: (slug: string) => void;
}) => {
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return GUIDES.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.excerpt.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [search]);

  const essentials = GUIDES.filter((g) => g.priority === "Essentiel");

  return (
    <>
      {/* Hero */}
      <div className="rounded-2xl border bg-gradient-to-br from-primary/15 via-card/60 to-background p-5 mb-6 card-neon-border">
        <div className="flex items-center gap-2 mb-2">
          <BookOpen className="text-primary" size={20} />
          <span className="text-xs font-mono text-primary uppercase tracking-wider">
            Centre d'aide
          </span>
        </div>
        <h2 className="font-display text-2xl font-bold neon-text leading-tight">
          Guides &amp; Tutoriels
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Des articles pas-à-pas écrits à partir de la configuration réelle de
          ton application. {GUIDES.length} guides répartis en{" "}
          {CATEGORIES.length} catégories.
        </p>
        <div className="relative mt-4">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un guide (ex: telegram, sauvegarde, wallet…)"
            className="pl-9 bg-background/60"
          />
        </div>
      </div>

      {/* Search results */}
      {search.trim() && (
        <section className="mb-6">
          <h3 className="font-display text-sm font-semibold mb-3 text-muted-foreground uppercase tracking-wider">
            {filtered.length} résultat{filtered.length > 1 ? "s" : ""}
          </h3>
          <div className="space-y-2">
            {filtered.map((g) => (
              <GuideCard key={g.id} guide={g} onOpen={() => goArticle(g.slug)} />
            ))}
            {filtered.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-6">
                Aucun guide ne correspond à « {search} ».
              </p>
            )}
          </div>
        </section>
      )}

      {!search.trim() && (
        <>
          {/* Catégories */}
          <section className="mb-6">
            <h3 className="font-display text-sm font-semibold mb-3 text-muted-foreground uppercase tracking-wider">
              Catégories
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {CATEGORIES.map((c) => (
                <CategoryCard
                  key={c.id}
                  cat={c}
                  count={GUIDES.filter((g) => g.category === c.id).length}
                  onOpen={() => goCategory(c.id)}
                />
              ))}
            </div>
          </section>

          {/* Essentiels */}
          <section className="mb-6">
            <h3 className="font-display text-sm font-semibold mb-3 text-muted-foreground uppercase tracking-wider">
              À faire en priorité
            </h3>
            <div className="space-y-2">
              {essentials.map((g) => (
                <GuideCard key={g.id} guide={g} onOpen={() => goArticle(g.slug)} />
              ))}
            </div>
          </section>

          {/* Tous */}
          <section className="mb-6">
            <h3 className="font-display text-sm font-semibold mb-3 text-muted-foreground uppercase tracking-wider">
              Tous les guides
            </h3>
            <div className="space-y-2">
              {GUIDES.map((g) => (
                <GuideCard key={g.id} guide={g} onOpen={() => goArticle(g.slug)} />
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
};

const CategoryView = ({
  cat,
  back,
  goArticle,
}: {
  cat: GuideCategory;
  back: () => void;
  goArticle: (slug: string) => void;
}) => {
  const meta = CATEGORIES.find((c) => c.id === cat)!;
  const list = GUIDES.filter((g) => g.category === cat);
  const Icon = meta.icon;
  return (
    <>
      <button
        onClick={back}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary mb-3"
      >
        <ArrowLeft size={14} /> Centre d'aide
      </button>
      <div className="flex items-center gap-3 mb-4">
        <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
          <Icon size={22} />
        </div>
        <div>
          <h2 className="font-display text-xl font-bold neon-text">
            {meta.label}
          </h2>
          <p className="text-xs text-muted-foreground">{meta.description}</p>
        </div>
      </div>
      <div className="space-y-2">
        {list.map((g) => (
          <GuideCard key={g.id} guide={g} onOpen={() => goArticle(g.slug)} />
        ))}
      </div>
    </>
  );
};

const ArticleView = ({
  slug,
  back,
  goArticle,
  goCategory,
}: {
  slug: string;
  back: () => void;
  goArticle: (slug: string) => void;
  goCategory: (c: GuideCategory) => void;
}) => {
  const guide = findGuideBySlug(slug);
  if (!guide) {
    return (
      <div className="text-center py-12">
        <p className="text-sm text-muted-foreground">Guide introuvable.</p>
        <Button variant="ghost" onClick={back} className="mt-3">
          Retour
        </Button>
      </div>
    );
  }
  const Icon = guide.icon;
  const cat = CATEGORIES.find((c) => c.id === guide.category)!;
  const related = (guide.relatedSlugs || [])
    .map(findGuideBySlug)
    .filter((g): g is Guide => Boolean(g));

  return (
    <article>
      {/* Breadcrumb */}
      <div className="flex items-center gap-1 text-xs text-muted-foreground mb-3 flex-wrap">
        <button
          onClick={back}
          className="hover:text-primary flex items-center gap-1"
        >
          <ArrowLeft size={12} /> Centre d'aide
        </button>
        <ChevronRight size={12} />
        <button
          onClick={() => goCategory(guide.category)}
          className="hover:text-primary"
        >
          {cat.label}
        </button>
      </div>

      {/* Header */}
      <header className="rounded-2xl border bg-gradient-to-br from-primary/10 via-card/60 to-background p-5 mb-5 card-neon-border">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <div className="rounded-lg bg-primary/15 p-2 text-primary">
            <Icon size={18} />
          </div>
          <Badge
            variant="outline"
            className={`text-[10px] ${PRIORITY_STYLES[guide.priority]}`}
          >
            {guide.priority}
          </Badge>
          <Badge variant="outline" className="text-[10px]">
            {guide.difficulty}
          </Badge>
        </div>
        <h1 className="font-display text-2xl font-bold neon-text leading-tight">
          {guide.title}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">{guide.subtitle}</p>

        <div className="flex items-center gap-3 mt-4 text-[11px] text-muted-foreground flex-wrap">
          <span className="flex items-center gap-1">
            <Clock size={11} /> {guide.readingTime} de lecture
          </span>
          <span className="flex items-center gap-1">
            <Calendar size={11} /> Mis à jour {formatDate(guide.updatedAt)}
          </span>
        </div>
        {guide.tags.length > 0 && (
          <div className="flex items-center gap-1.5 mt-3 flex-wrap">
            {guide.tags.map((t) => (
              <span
                key={t}
                className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex items-center gap-1"
              >
                <Hash size={9} /> {t}
              </span>
            ))}
          </div>
        )}
      </header>

      <p className="text-sm leading-relaxed mb-5">{guide.excerpt}</p>

      {/* Prerequisites & outcomes */}
      <div className="grid gap-3 mb-5">
        {guide.prerequisites && guide.prerequisites.length > 0 && (
          <div className="rounded-xl border bg-card/40 p-4">
            <div className="flex items-center gap-2 mb-2">
              <ListChecks size={14} className="text-primary" />
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Prérequis
              </p>
            </div>
            <ul className="space-y-1 text-sm">
              {guide.prerequisites.map((p, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-primary">›</span>
                  {p}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="rounded-xl border bg-card/40 p-4">
          <div className="flex items-center gap-2 mb-2">
            <Target size={14} className="text-primary" />
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Ce que tu auras à la fin
            </p>
          </div>
          <ul className="space-y-1 text-sm">
            {guide.outcomes.map((o, i) => (
              <li key={i} className="flex gap-2">
                <CheckCircle2 size={14} className="text-primary mt-0.5 shrink-0" />
                {o}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* TOC */}
      <nav className="rounded-xl border bg-card/40 p-4 mb-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
          Sommaire
        </p>
        <ol className="space-y-1.5 text-sm">
          {guide.sections.map((s, i) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="flex gap-2 hover:text-primary transition-colors"
              >
                <span className="text-muted-foreground tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {/* Sections */}
      <div className="space-y-6">
        {guide.sections.map((s) => (
          <section
            key={s.id}
            id={s.id}
            className="scroll-mt-20 rounded-xl border bg-card/40 p-5"
          >
            <h3 className="font-display text-lg font-semibold mb-3 neon-text">
              {s.title}
            </h3>
            <div className="space-y-3">
              {s.blocks.map((b, i) => (
                <Block key={i} block={b} />
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* FAQ */}
      {guide.faq && guide.faq.length > 0 && (
        <section className="mt-6 rounded-xl border bg-card/40 p-5">
          <h3 className="font-display text-lg font-semibold mb-3">
            Questions fréquentes
          </h3>
          <div className="space-y-3">
            {guide.faq.map((f, i) => (
              <div key={i}>
                <p className="text-sm font-semibold">{f.q}</p>
                <p className="text-sm text-muted-foreground mt-1">{f.a}</p>
                {i < guide.faq!.length - 1 && <Separator className="mt-3" />}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Related */}
      {related.length > 0 && (
        <section className="mt-6">
          <h3 className="font-display text-sm font-semibold mb-3 text-muted-foreground uppercase tracking-wider">
            Pour aller plus loin
          </h3>
          <div className="space-y-2">
            {related.map((g) => (
              <GuideCard key={g.id} guide={g} onOpen={() => goArticle(g.slug)} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
};

// ---------- ROOT ----------
const AdminGuides = ({ onBack }: AdminGuidesProps) => {
  const [view, setView] = useState<View>({ type: "home" });
  const [search, setSearch] = useState("");

  const goHome = () => {
    setView({ type: "home" });
    setSearch("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const goCategory = (cat: GuideCategory) => {
    setView({ type: "category", cat });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const goArticle = (slug: string) => {
    setView({ type: "article", slug });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <button
          onClick={goHome}
          className="flex items-center gap-2 hover:opacity-80 transition-opacity"
        >
          <BookOpen className="text-primary" size={22} />
          <h2 className="font-display text-lg font-bold neon-text">
            Guides
          </h2>
        </button>
      </div>

      {view.type === "home" && (
        <HomeView
          search={search}
          setSearch={setSearch}
          goCategory={goCategory}
          goArticle={goArticle}
        />
      )}
      {view.type === "category" && (
        <CategoryView cat={view.cat} back={goHome} goArticle={goArticle} />
      )}
      {view.type === "article" && (
        <ArticleView
          slug={view.slug}
          back={goHome}
          goArticle={goArticle}
          goCategory={goCategory}
        />
      )}
    </div>
  );
};

export default AdminGuides;
