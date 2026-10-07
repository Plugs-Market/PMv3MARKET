import { optimizedStorageUrl } from "@/lib/supabaseImage";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Star, User, EyeOff, Package, ImageIcon } from "lucide-react";
import { allReviewsQuery } from "@/lib/publicQueries";
import { useNavigate } from "@/lib/router-compat";
import { productPath } from "../preview";
import { markdownUser } from "@/lib/markdownUser";
import { ReviewImageGrid } from "@/components/ProductReviews";
import ShapesNav from "./ShapesNav";
import BubblesPageHeader from "./BubblesPageHeader";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import "./home-shapes.css";

interface Review {
  id: string;
  rating: number;
  comment: string;
  is_anonymous: boolean;
  username: string | null;
  created_at: string;
  product_id: string;
  product_name: string;
  product_image: string | null;
  images?: string[];
}

type Filter = "all" | "photos" | 1 | 2 | 3 | 4 | 5;
const PAGE = 12;

function Stars({ value, size = 12 }: { value: number; size?: number }) {
  return (
    <span className="hs-rv-stars" aria-label={`${value} sur 5`}>
      {[1, 2, 3, 4, 5].map((s) => (
        <Star key={s} size={size} className={value >= s ? "is-on" : ""} />
      ))}
    </span>
  );
}

function timeAgo(d: string) {
  const m = Math.floor((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 1) return "À l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const j = Math.floor(h / 24);
  if (j < 30) return `il y a ${j} j`;
  return `il y a ${Math.floor(j / 30)} mois`;
}

export default function ReviewsShapes() {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const q = useQuery(allReviewsQuery());
  const reviews: Review[] = (q.data?.success ? (q.data.reviews as unknown as Review[]) : []) ?? [];
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);

  const stats = useMemo(() => {
    const counts = [0, 0, 0, 0, 0];
    let sum = 0;
    for (const r of reviews) { counts[r.rating - 1] = (counts[r.rating - 1] ?? 0) + 1; sum += r.rating; }
    return { counts, avg: reviews.length ? sum / reviews.length : 0 };
  }, [reviews]);

  const list = useMemo(() => {
    if (filter === "all") return reviews;
    if (filter === "photos") return reviews.filter((r) => r.images && r.images.length > 0);
    return reviews.filter((r) => r.rating === filter);
  }, [reviews, filter]);

  useEffect(() => setShown(PAGE), [filter]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => {
      if (e[0]?.isIntersecting) setShown((n) => n + PAGE);
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [list.length]);

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "Tous" },
    { id: 5, label: "5★" }, { id: 4, label: "4★" }, { id: 3, label: "3★" },
    { id: 2, label: "2★" }, { id: 1, label: "1★" },
    { id: "photos", label: "Avec photos" },
  ];

  return (
    <div className="hs-root bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />

      <TelegramPageHeader title="Avis clients" />
      <BubblesPageHeader title="Avis clients" />

      <section className="hs-section hs-section--alt hs-rv-summary">
        <div className="hs-rv-score">
          <span className="hs-rv-avg">{q.isPending && reviews.length === 0 ? "–" : stats.avg.toFixed(1)}</span>
          <Stars value={Math.round(stats.avg)} size={18} />
          <span className="text-xs text-muted-foreground">{q.isPending && reviews.length === 0 ? "\u00a0" : `${reviews.length} avis`}</span>
        </div>
        <div className="hs-rv-bars">
          {[5, 4, 3, 2, 1].map((n) => {
            const c = stats.counts[n - 1] ?? 0;
            const pct = reviews.length ? (c / reviews.length) * 100 : 0;
            return (
              <button key={n} className="hs-rv-bar" onClick={() => setFilter(n as Filter)}>
                <span className="w-6 text-xs text-muted-foreground">{n}★</span>
                <span className="hs-rv-track"><span style={{ width: `${pct}%` }} /></span>
                <span className="w-7 text-right text-xs text-muted-foreground">{c}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="hs-rv-filters" role="tablist">
        {filters.map((f) => (
          <button key={String(f.id)} role="tab" aria-selected={filter === f.id} data-active={filter === f.id}
            className="hs-rv-pill" onClick={() => setFilter(f.id)}>
            {f.id === "photos" && <ImageIcon size={12} />}{f.label}
          </button>
        ))}
      </div>

      <section className="hs-section hs-rv-list">
        {q.isPending && reviews.length === 0 ? (
          <div className="space-y-3 py-2" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-20 rounded-2xl bg-muted/30 animate-pulse" />)}</div>
        ) : list.length === 0 ? (
          <p className="text-muted-foreground text-center py-12">Aucun avis pour ce filtre</p>
        ) : (
          list.slice(0, shown).map((r) => (
            <article key={r.id} className="hs-rv-bubble">
              <div className="flex items-center gap-2.5">
                <span className="hs-rv-avatar">{r.is_anonymous ? <EyeOff size={14} /> : <User size={14} />}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground truncate">{r.is_anonymous ? "Anonyme" : r.username}</p>
                  <div className="flex items-center gap-2">
                    <Stars value={r.rating} />
                    <span className="text-[10px] text-muted-foreground">{timeAgo(r.created_at)}</span>
                  </div>
                </div>
              </div>
              <div className="text-sm text-foreground/85 leading-relaxed break-words mt-2"
                dangerouslySetInnerHTML={{ __html: markdownUser(r.comment) }} />
              {r.images && r.images.length > 0 && <div className="mt-2"><ReviewImageGrid images={r.images} /></div>}
              <button className="hs-rv-product" onClick={() => navigate(productPath(window.location.pathname, r.product_id))}>
                {r.product_image
                  ? <img src={optimizedStorageUrl(r.product_image, { width: 160, quality: 72 })} alt={r.product_name} loading="lazy" />
                  : <span className="hs-rv-noimg"><Package size={14} /></span>}
                <span className="truncate text-xs font-medium text-foreground">{r.product_name}</span>
              </button>
            </article>
          ))
        )}
        {shown < list.length && <div ref={sentinel} className="h-8" />}
      </section>

      <ShapesNav v2 />
    </div>
  );
}
