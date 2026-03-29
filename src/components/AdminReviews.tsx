import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Star, Trash2, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

interface Review {
  id: string;
  rating: number;
  comment: string;
  is_anonymous: boolean;
  username: string;
  created_at: string;
  product_name: string;
  product_image: string | null;
}

const AdminReviews = ({ isReadOnly = false }: { isReadOnly?: boolean }) => {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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

  const handleDelete = async (reviewId: string) => {
    if (!confirm("Supprimer cet avis ?")) return;
    setDeletingId(reviewId);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("product-reviews", {
        body: { action: "admin_delete_review", session_token: token, product_id: reviewId },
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
      setDeletingId(null);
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
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{reviews.length} avis au total</span>
        <Button variant="ghost" size="icon" onClick={fetchReviews}>
          <RefreshCw size={16} />
        </Button>
      </div>

      {reviews.length === 0 ? (
        <p className="text-muted-foreground text-center py-8">Aucun avis pour le moment</p>
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => (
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
                    </p>
                  </div>
                </div>

                {!isReadOnly && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => handleDelete(review.id)}
                    disabled={deletingId === review.id}
                  >
                    {deletingId === review.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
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
              </div>

              <p className="text-sm text-foreground/80">{review.comment}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminReviews;
