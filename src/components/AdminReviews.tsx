import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Star, Trash2, Loader2, RefreshCw, Check, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { ReviewImageGrid } from "@/components/ProductReviews";

interface Review {
  id: string;
  rating: number;
  comment: string;
  is_anonymous: boolean;
  username: string;
  created_at: string;
  product_name: string;
  product_image: string | null;
  source: "app" | "telegram";
  status: "approved" | "pending" | "rejected";
  telegram_chat_id: string | null;
  telegram_username: string | null;
  images?: string[];
}

const AdminReviews = ({ }: {}) => {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [tab, setTab] = useState<"pending" | "all">("pending");

  const fetchReviews = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("product-reviews", {
        body: { action: "admin_list_reviews", session_token: token },
      });
      if (!error && data?.success) {
        setReviews(data.reviews || []);
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReviews();
  }, []);

  const pendingCount = useMemo(() => reviews.filter((r) => r.status === "pending").length, [reviews]);
  const visible = useMemo(
    () => (tab === "pending" ? reviews.filter((r) => r.status === "pending") : reviews),
    [reviews, tab],
  );

  const handleApprove = async (reviewId: string) => {
    setActingId(reviewId);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("product-reviews", {
        body: { action: "admin_approve_review", session_token: token, review_id: reviewId },
      });
      if (!error && data?.success) {
        toast.success("Avis approuvé et publié");
        setReviews((prev) => prev.map((r) => (r.id === reviewId ? { ...r, status: "approved" } : r)));
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setActingId(null);
    }
  };

  const handleDelete = async (reviewId: string) => {
    if (!confirm("Supprimer cet avis ?")) return;
    setActingId(reviewId);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("product-reviews", {
        body: { action: "admin_delete_review", session_token: token, review_id: reviewId },
      });
      if (!error && data?.success) {
        toast.success("Avis supprimé");
        setReviews((prev) => prev.filter((r) => r.id !== reviewId));
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setActingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="animate-spin text-primary" size={24} />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-2 shrink-0 pb-3">
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={tab === "pending" ? "default" : "outline"}
            onClick={() => setTab("pending")}
            className="relative"
          >
            En attente
            {pendingCount > 0 && (
              <span className="ml-2 inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-yellow-500 text-[10px] font-bold text-black">
                {pendingCount}
              </span>
            )}
          </Button>
          <Button
            size="sm"
            variant={tab === "all" ? "default" : "outline"}
            onClick={() => setTab("all")}
          >
            Tous ({reviews.length})
          </Button>
        </div>
        <Button variant="ghost" size="icon" onClick={fetchReviews}>
          <RefreshCw size={16} />
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [touch-action:pan-y] pb-2">
      {visible.length === 0 ? (
        <p className="text-muted-foreground text-center py-8">
          {tab === "pending" ? "Aucun avis en attente" : "Aucun avis pour le moment"}
        </p>
      ) : (
        <div className="space-y-3">

          {visible.map((review) => (
            <div key={review.id} className="p-4 rounded-xl bg-card card-neon-border space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {review.product_image && (
                    <img
                      src={review.product_image}
                      alt=""
                      className="w-10 h-10 rounded-lg object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{review.product_name}</p>
                    <p className="text-xs text-muted-foreground">
                      par {review.is_anonymous ? "Anonyme" : review.username}
                      {review.source === "telegram" && review.telegram_chat_id && (
                        <span className="ml-1 text-muted-foreground/70">· ID {review.telegram_chat_id}</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {review.status === "pending" && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-emerald-500 hover:text-emerald-400"
                      onClick={() => handleApprove(review.id)}
                      disabled={actingId === review.id}
                      title="Approuver et publier"
                    >
                      {actingId === review.id ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Check size={16} />
                      )}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => handleDelete(review.id)}
                    disabled={actingId === review.id}
                    title="Supprimer"
                  >
                    {actingId === review.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                  </Button>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex gap-0.5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      size={14}
                      className={i < review.rating ? "text-yellow-400 fill-yellow-400" : "text-muted-foreground"}
                    />
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">
                  {new Date(review.created_at).toLocaleDateString("fr-FR")}
                </span>
                {review.source === "telegram" && (
                  <Badge variant="outline" className="gap-1 text-[10px] border-sky-500/40 text-sky-400">
                    <Send size={10} /> Telegram
                  </Badge>
                )}
                {review.status === "pending" && (
                  <Badge className="text-[10px] bg-yellow-500/20 text-yellow-400 border-yellow-500/40">
                    En attente
                  </Badge>
                )}
                {review.status === "approved" && (
                  <Badge className="text-[10px] bg-emerald-500/20 text-emerald-400 border-emerald-500/40">
                    Publié
                  </Badge>
                )}
              </div>

              {review.comment && (
                <p className="text-sm text-foreground/80 whitespace-pre-wrap">{review.comment}</p>
              )}

              {review.images && review.images.length > 0 && (
                <ReviewImageGrid images={review.images} />
              )}
            </div>
          ))}
        </div>
      )}
      </div>
    </div>

  );
};

export default AdminReviews;
