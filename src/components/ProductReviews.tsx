import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useTelegram } from "@/hooks/useTelegram";
import { Star, Send, Trash2, User, EyeOff, ImagePlus, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { markdownUser } from "@/lib/markdownUser";
import ImageLightbox from "@/components/ImageLightbox";

interface Review {
  id: string;
  rating: number;
  comment: string;
  is_anonymous: boolean;
  username: string | null;
  created_at: string;
  is_mine?: boolean;
  images?: string[];
}

const MAX_IMAGES = 6;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_SIZE = 8 * 1024 * 1024;

function StarRating({ value, onChange, readonly = false }: { value: number; onChange?: (v: number) => void; readonly?: boolean }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          disabled={readonly}
          className={`transition-colors ${readonly ? "cursor-default" : "cursor-pointer"}`}
          onMouseEnter={() => !readonly && setHover(star)}
          onMouseLeave={() => !readonly && setHover(0)}
          onClick={() => onChange?.(star)}
        >
          <Star
            size={readonly ? 14 : 24}
            className={`transition-colors ${
              (hover || value) >= star ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/30"
            }`}
          />
        </button>
      ))}
    </div>
  );
}

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "À l'instant";
  if (mins < 60) return `il y a ${mins}min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `il y a ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `il y a ${days}j`;
  const months = Math.floor(days / 30);
  return `il y a ${months} mois`;
}

/** Grid of review images, click to open lightbox. */
export function ReviewImageGrid({ images }: { images: string[] }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  if (!images || images.length === 0) return null;
  const n = images.length;
  const cols = n === 1 ? "grid-cols-1" : n === 2 ? "grid-cols-2" : "grid-cols-3";
  return (
    <>
      <div className={`grid gap-1.5 ${cols}`}>
        {images.map((url, i) => (
          <button
            key={i}
            type="button"
            onClick={(e) => { e.stopPropagation(); setOpenIdx(i); }}
            className="relative aspect-square overflow-hidden rounded-lg border border-border bg-secondary group"
          >
            <img
              src={url}
              alt={`Image ${i + 1}`}
              loading="lazy"
              className="w-full h-full object-cover group-active:scale-[0.98] transition-transform"
            />
          </button>
        ))}
      </div>
      {openIdx !== null && (
        <ImageLightbox images={images} initialIndex={openIdx} onClose={() => setOpenIdx(null)} />
      )}
    </>
  );
}

export default function ProductReviews({ productId }: { productId: string }) {
  const { user } = useAuth();
  const { isTelegram, loading: tgLoading } = useTelegram();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [canReview, setCanReview] = useState(false);

  const [pickedFiles, setPickedFiles] = useState<{ file: File; previewUrl: string }[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasReviewed = reviews.some((r) => r.is_mine);

  const fetchReviews = useCallback(async () => {
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("product-reviews", {
        body: { action: "get_reviews", product_id: productId, session_token: token || undefined },
      });
      if (!error && data?.success) {
        setReviews(data.reviews);
        setCanReview(!!data.can_review);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => { fetchReviews(); }, [fetchReviews]);

  // Revoke local preview URLs on unmount
  useEffect(() => {
    return () => {
      pickedFiles.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const remaining = MAX_IMAGES - pickedFiles.length;
    if (remaining <= 0) { toast.error(`Maximum ${MAX_IMAGES} images`); return; }
    const chosen: { file: File; previewUrl: string }[] = [];
    for (const f of Array.from(list).slice(0, remaining)) {
      if (!ALLOWED_TYPES.includes(f.type)) { toast.error("Format non supporté"); continue; }
      if (f.size > MAX_SIZE) { toast.error(`${f.name} : trop volumineux (max 8 Mo)`); continue; }
      chosen.push({ file: f, previewUrl: URL.createObjectURL(f) });
    }
    setPickedFiles((prev) => [...prev, ...chosen]);
  };

  const removePicked = (idx: number) => {
    setPickedFiles((prev) => {
      const copy = [...prev];
      const [removed] = copy.splice(idx, 1);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return copy;
    });
  };

  async function uploadPickedImages(sessionToken: string | null, tgInitData: string): Promise<string[]> {
    if (pickedFiles.length === 0) return [];
    const body: Record<string, unknown> = {
      action: "prepare_review_uploads",
      files: pickedFiles.map((p) => ({ type: p.file.type, size: p.file.size })),
    };
    if (sessionToken) body.session_token = sessionToken;
    if (tgInitData) body.init_data = tgInitData;

    const { data, error } = await supabase.functions.invoke("product-reviews", { body });
    if (error || !data?.success || !Array.isArray(data.uploads)) {
      throw new Error(data?.error || "Préparation upload échouée");
    }
    const uploads: { path: string; token: string; url: string }[] = data.uploads;
    const supaBase = import.meta.env.VITE_SUPABASE_URL as string;

    await Promise.all(
      uploads.map(async (u, i) => {
        const f = pickedFiles[i].file;
        const url = `${supaBase}/storage/v1/object/upload/sign/chat-images/${u.path}?token=${encodeURIComponent(u.token)}`;
        const res = await fetch(url, {
          method: "PUT",
          headers: { "Content-Type": f.type, "x-upsert": "false" },
          body: f,
        });
        if (!res.ok) throw new Error(`Upload ${i + 1} échoué`);
      }),
    );
    return uploads.map((u) => u.path);
  }

  const handleSubmit = async () => {
    if (rating === 0) { toast.error("Sélectionnez une note"); return; }
    if (!comment.trim()) { toast.error("Écrivez un commentaire"); return; }

    setSubmitting(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const tgInitData =
        typeof window !== "undefined"
          ? (window as any)?.Telegram?.WebApp?.initData || ""
          : "";
      const useTelegramFlow = !user && isTelegram && tgInitData;

      // 1) Upload images first (if any)
      let imagePaths: string[] = [];
      try {
        imagePaths = await uploadPickedImages(useTelegramFlow ? null : token, useTelegramFlow ? tgInitData : "");
      } catch (e) {
        toast.error((e as Error).message || "Erreur upload images");
        setSubmitting(false);
        return;
      }

      // 2) Submit review
      const body = useTelegramFlow
        ? {
            action: "add_telegram_review",
            product_id: productId,
            rating,
            comment: comment.trim(),
            is_anonymous: isAnonymous,
            init_data: tgInitData,
            images: imagePaths,
          }
        : {
            action: "add_review",
            product_id: productId,
            rating,
            comment: comment.trim(),
            is_anonymous: isAnonymous,
            session_token: token,
            images: imagePaths,
          };

      const { data, error } = await supabase.functions.invoke("product-reviews", { body });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de l'envoi");
      } else {
        toast.success("Avis envoyé ! Il sera publié après validation par un administrateur.");
        setRating(0);
        setComment("");
        setIsAnonymous(false);
        pickedFiles.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        setPickedFiles([]);
        fetchReviews();
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (reviewId: string) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("product-reviews", {
      body: { action: "delete_review", product_id: reviewId, session_token: token },
    });
    if (!error && data?.success) {
      toast.success("Avis supprimé");
      fetchReviews();
    } else {
      toast.error(data?.error || "Erreur");
    }
  };

  const avgRating = reviews.length > 0
    ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
    : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="font-display font-bold text-foreground">
          Avis ({reviews.length})
        </h3>
        {reviews.length > 0 && (
          <div className="flex items-center gap-1.5">
            <StarRating value={Math.round(avgRating)} readonly />
            <span className="text-sm font-medium text-foreground">
              {avgRating.toFixed(1)}
            </span>
          </div>
        )}
      </div>

      {/* Form */}
      {((user && !hasReviewed) || (!user && isTelegram)) && (
        <div className="rounded-xl border border-border bg-secondary/50 p-4 space-y-3">
          <p className="text-sm font-medium text-foreground">Laisser un avis</p>
          <p className="text-[11px] text-muted-foreground -mt-1">
            {!user && isTelegram
              ? "Avis envoyé via Telegram, publié après validation d'un administrateur."
              : "Votre avis sera publié après validation par un administrateur."}
          </p>

          <StarRating value={rating} onChange={setRating} />

          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Votre commentaire... (markdown : **gras**, *italique*, __souligné__, ~~barré~~, [lien](https://…), ```code```)"
            maxLength={1000}
            className="resize-none bg-background"
            rows={3}
          />

          {comment.trim() && (
            <div className="rounded-lg border border-border bg-background/60 p-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">Aperçu</p>
              <div
                className="text-sm text-foreground leading-relaxed break-words"
                dangerouslySetInnerHTML={{ __html: markdownUser(comment) }}
              />
            </div>
          )}

          {/* Image picker */}
          <div className="space-y-2">
            {pickedFiles.length > 0 && (
              <div className="grid grid-cols-3 gap-1.5">
                {pickedFiles.map((p, i) => (
                  <div key={i} className="relative aspect-square rounded-lg overflow-hidden border border-border bg-background">
                    <img src={p.previewUrl} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removePicked(i)}
                      className="absolute top-1 right-1 p-1 rounded-full bg-background/80 text-foreground hover:bg-destructive hover:text-destructive-foreground transition-colors"
                      aria-label="Retirer"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={pickedFiles.length >= MAX_IMAGES || submitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background/50 py-2 text-xs text-muted-foreground hover:text-foreground hover:border-primary transition-colors disabled:opacity-50"
            >
              <ImagePlus size={14} />
              Ajouter des images ({pickedFiles.length}/{MAX_IMAGES})
            </button>
          </div>

          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
              <Switch checked={isAnonymous} onCheckedChange={setIsAnonymous} />
              <EyeOff size={14} />
              Anonyme
            </label>

            <Button
              size="sm"
              onClick={handleSubmit}
              disabled={submitting || rating === 0 || !comment.trim()}
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {submitting ? "Envoi..." : "Envoyer"}
            </Button>
          </div>
        </div>
      )}

      {!user && !isTelegram && !tgLoading && (
        <p className="text-sm text-muted-foreground text-center py-2">
          Connectez-vous pour laisser un avis
        </p>
      )}

      {user && hasReviewed && (
        <p className="text-xs text-muted-foreground text-center">
          Vous avez déjà publié un avis sur ce produit
        </p>
      )}

      {/* Reviews list */}
      {loading ? (
        <p className="text-sm text-muted-foreground text-center">Chargement...</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-4">
          Aucun avis pour le moment
        </p>
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => (
            <div key={review.id} className="rounded-xl border border-border bg-card p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-secondary flex items-center justify-center">
                    {review.is_anonymous ? (
                      <EyeOff size={13} className="text-muted-foreground" />
                    ) : (
                      <User size={13} className="text-muted-foreground" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {review.is_anonymous ? "Anonyme" : review.username}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {timeAgo(review.created_at)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StarRating value={review.rating} readonly />
                  {review.is_mine && (
                    <button onClick={() => handleDelete(review.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
              <div
                className="text-sm text-muted-foreground leading-relaxed pl-9 break-words"
                dangerouslySetInnerHTML={{ __html: markdownUser(review.comment) }}
              />
              {review.images && review.images.length > 0 && (
                <div className="pl-9 pt-1">
                  <ReviewImageGrid images={review.images} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
