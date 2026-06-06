import { useEffect, useState } from "react";
import { ArrowLeft, Users, Copy, Check, Link2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { scrollToPageTop } from "@/lib/scroll";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const ReferralsPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [referralLink, setReferralLink] = useState<string | null>(null);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [botMissing, setBotMissing] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    scrollToPageTop();
  }, []);

  useEffect(() => {
    const load = async () => {
      const token = localStorage.getItem("plugs_market_token");
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const { data, error } = await supabase.functions.invoke("user-referral", {
          body: { action: "get", session_token: token },
        });
        if (error) throw error;
        if (data?.success) {
          setReferralCode(data.referral_code || null);
          setReferralLink(data.referral_link || null);
          setBotMissing(!data.bot_username);
        }
      } catch (e) {
        console.error("[referrals] load failed:", e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleBack = () => navigate("/?tab=contact");

  const handleCopy = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      toast.success("Lien copié !");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Impossible de copier le lien");
    }
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={handleBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <h2 className="font-display text-2xl font-bold neon-text">Parrainages</h2>
      </div>

      <div className="flex flex-col items-center gap-4 mb-8">
        <div className="w-20 h-20 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
          <Users className="text-primary" size={36} />
        </div>
        <p className="text-muted-foreground text-center text-sm max-w-xs">
          Partagez votre lien d'invitation. Chaque personne qui démarre le bot avec ce lien sera liée à votre compte.
        </p>
      </div>

      {loading ? (
        <div className="text-center text-sm text-muted-foreground py-8">Chargement…</div>
      ) : botMissing ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-center text-muted-foreground">
          Le bot Telegram n'est pas encore configuré. Le lien de parrainage sera disponible dès que l'administrateur l'aura connecté.
        </div>
      ) : referralLink ? (
        <div className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-5 shadow-[0_0_30px_rgba(139,92,246,0.15)]">
          <div className="flex items-center gap-2 mb-3">
            <Link2 size={16} className="text-primary" />
            <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
              Votre lien de parrainage
            </span>
          </div>

          <div className="rounded-lg bg-background/50 border border-primary/20 px-3 py-3 mb-4 break-all text-sm font-mono text-foreground">
            {referralLink}
          </div>

          <Button
            onClick={handleCopy}
            className="w-full gap-2 bg-gradient-to-r from-primary to-secondary hover:opacity-90"
            size="lg"
          >
            {copied ? (
              <>
                <Check size={18} /> Copié !
              </>
            ) : (
              <>
                <Copy size={18} /> Copier le lien
              </>
            )}
          </Button>

          {referralCode && (
            <p className="text-xs text-center text-muted-foreground mt-4">
              Code : <span className="font-mono text-foreground">{referralCode}</span>
            </p>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card/40 p-4 text-sm text-center text-muted-foreground">
          Connectez-vous pour obtenir votre lien de parrainage.
        </div>
      )}
    </div>
  );
};

export default ReferralsPage;
