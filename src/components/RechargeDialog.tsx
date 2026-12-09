import { useV2PayHint } from "@/hooks/useV2PayMethods";
import { useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cartInvoke } from "@/lib/cart/cart-client";
import { createBtcpayRecharge } from "@/lib/btcpay/btcpay.functions";
import { Loader2, Bitcoin, ArrowRight, CreditCard, Ticket } from "lucide-react";
import { toast } from "sonner";
import { usePaymentMethods } from "@/hooks/usePaymentMethods";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import PayPalFFPaymentDialog from "@/components/PayPalFFPaymentDialog";

const AMOUNTS = [5, 10, 20, 50, 100, 200];

const RechargeDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) => {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [rechargeCode, setRechargeCode] = useState("");
  const { isEnabled, loading: pmLoading } = usePaymentMethods();
  const v2PayHint = useV2PayHint(isEnabled("btcpay"));
  const [method, setMethod] = useState<"choose" | "pcs" | "paypal_ff" | "btcpay" | "code">("choose");
  const [paypalFFDialog, setPaypalFFDialog] = useState<{ orderId: string; amount: number; email: string } | null>(null);
  const [customAmount, setCustomAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const getToken = () => localStorage.getItem("plugs_market_token");

  const startBtcpayRecharge = async (amount: number) => {
    const token = getToken();
    if (!token) { toast.error("Connectez-vous pour recharger"); return; }
    setLoading(true);
    try {
      const res = await createBtcpayRecharge({ data: { session_token: token, amount_eur: amount, return_url: `${window.location.origin}/?tab=profile` } });
      if (!res.success || !res.checkout_link) { toast.error(("error" in res && res.error) || "Erreur v2 PAY"); return; }
      window.location.href = res.checkout_link;
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  };

  const redeemRechargeCode = async () => {
    const code = rechargeCode.trim().toUpperCase();
    if (code.length < 4) {
      toast.error("Code invalide");
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await cartInvoke({
        body: { action: "redeem_recharge_coupon", token: getToken(), code },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Code invalide");
        return;
      }
      toast.success(`Solde crédité de ${Number(data.amount_eur).toFixed(2)} €`);
      setRechargeCode("");
      await refreshUser();
      handleClose();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  };

  const createPcsRecharge = async (amount: number) => {
    setLoading(true);
    try {
      const { data, error } = await cartInvoke({
        body: { action: "pcs_recharge", token: getToken(), amount_eur: amount },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de la création");
        return;
      }
      toast.success("Commande créée ! Envoyez vos codes PCS dans le ticket.");
      handleClose();
      navigate("/?tab=contact&orders=1", { replace: true });
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  };

  const createPaypalFFRecharge = async (amount: number) => {
    setLoading(true);
    try {
      const { data, error } = await cartInvoke({
        body: { action: "paypal_ff_recharge", token: getToken(), amount_eur: amount },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de la création");
        return;
      }
      setPaypalFFDialog({ orderId: data.order_id, amount: Number(data.amount_eur), email: data.paypal_ff_email || "" });
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  };



  const handleClose = () => {
    setMethod("choose");
    setCustomAmount("");
    onOpenChange(false);
  };

  const renderAmountSelector = (onSelect: (amount: number) => void) => (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {AMOUNTS.map((a) => (
          <Button
            key={a}
            variant="outline"
            className="h-12 text-base font-bold"
            onClick={() => onSelect(a)}
            disabled={loading}
          >
            {a}€
          </Button>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          type="number"
          min={5}
          max={10000}
          placeholder="Montant personnalisé (€)"
          className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm [font-size:16px_!important]"
          value={customAmount}
          onChange={(e) => setCustomAmount(e.target.value)}
        />
        <Button
          onClick={() => {
            const v = parseFloat(customAmount);
            if (v >= 5 && v <= 10000) onSelect(v);
            else toast.error("Montant entre 5€ et 10 000€");
          }}
          disabled={loading || !customAmount}
        >
          {loading ? <Loader2 className="animate-spin" size={16} /> : <ArrowRight size={16} />}
        </Button>
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {method === "btcpay" ? <Bitcoin className="text-primary" size={22} /> :
             method === "pcs" ? <CreditCard className="text-primary" size={22} /> :
             <ArrowRight className="text-primary" size={22} />}
            Recharger mon solde
          </DialogTitle>
          <DialogDescription>
            {method === "choose" ? "Choisissez votre méthode de rechargement" :
             method === "code" ? "Saisissez votre code de rechargement" :
             method === "pcs" ? "Sélectionnez le montant à recharger via PCS" :
             "Sélectionnez le montant à recharger"}
          </DialogDescription>
        </DialogHeader>

        {/* METHOD CHOOSER */}
        {method === "choose" && !pmLoading && (
          <div className="space-y-3">
            {isEnabled("btcpay") && (
              <button
                onClick={() => setMethod("btcpay")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                  <Bitcoin size={24} className="text-primary" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">v2 PAY</p>
                  <p className="text-xs text-muted-foreground">{v2PayHint}</p>
                </div>
              </button>
            )}
            <button
              onClick={() => setMethod("code")}
              className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
            >
              <div className="w-12 h-12 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
                <Ticket size={24} className="text-emerald-500" />
              </div>
              <div>
                <p className="font-semibold text-foreground">Code de rechargement</p>
                <p className="text-xs text-muted-foreground">Crédit immédiat avec un code à usage unique</p>
              </div>
            </button>
            {isEnabled("pcs") && (
              <button
                onClick={() => setMethod("pcs")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-blue-500/20 flex items-center justify-center shrink-0">
                  <CreditCard size={24} className="text-blue-500" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">Coupon PCS</p>
                  <p className="text-xs text-muted-foreground">Validation manuelle par un administrateur</p>
                </div>
              </button>
            )}
            {isEnabled("paypal_ff") && (
              <button
                onClick={() => setMethod("paypal_ff")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-sky-500/20 flex items-center justify-center shrink-0">
                  <span className="text-base font-bold text-sky-400">P</span>
                </div>
                <div>
                  <p className="font-semibold text-foreground">PayPal Friends & Family</p>
                  <p className="text-xs text-muted-foreground">Validation manuelle via ID de transaction</p>
                </div>
              </button>
            )}
            {!isEnabled("pcs") && !isEnabled("paypal_ff") && !isEnabled("btcpay") && (
              <p className="text-center text-sm text-muted-foreground py-6">
                Aucun mode de paiement disponible pour le moment.
              </p>
            )}
          </div>
        )}

        {pmLoading && method === "choose" && (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="animate-spin text-primary" size={24} />
          </div>
        )}

        {/* CODE DE RECHARGEMENT */}
        {method === "btcpay" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {AMOUNTS.map((a) => (
                <Button key={a} variant="outline" disabled={loading} onClick={() => startBtcpayRecharge(a)}>
                  {a} €
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground text-center">
              Vous serez redirigé vers la page de paiement v2 PAY. Le solde est crédité automatiquement une fois le paiement confirmé.
            </p>
            {loading && <div className="flex justify-center"><Loader2 className="animate-spin text-primary" /></div>}
            <Button variant="ghost" className="w-full" onClick={() => setMethod("choose")}>Retour</Button>
          </div>
        )}

        {method === "code" && (
          <div className="space-y-4">
            <div>
              <Input
                value={rechargeCode}
                onChange={(e) => setRechargeCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                className="font-mono text-center tracking-wider"
                autoComplete="off"
              />
            </div>
            <Button className="w-full" onClick={() => void redeemRechargeCode()} disabled={loading}>
              {loading && <Loader2 size={16} className="animate-spin mr-2" />}
              Valider le code
            </Button>
            <div className="flex items-center gap-2 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
              <Ticket className="text-emerald-500 shrink-0" size={14} />
              <p className="text-xs text-emerald-400">
                Le montant du code est crédité immédiatement sur votre solde. Chaque code ne peut être utilisé qu'une seule fois.
              </p>
            </div>
            <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => { setMethod("choose"); setRechargeCode(""); }}>
              ← Changer de méthode
            </Button>
          </div>
        )}

        {/* PCS FLOW */}
        {method === "pcs" && (
          <div className="space-y-4">
            {renderAmountSelector(createPcsRecharge)}
            <div className="flex items-center gap-2 p-2 rounded-lg bg-blue-500/10 border border-blue-500/20">
              <CreditCard className="text-blue-500 shrink-0" size={14} />
              <p className="text-xs text-blue-400">
                Une commande sera créée avec un ticket de support. Envoyez vos codes PCS en photo dans le ticket.
              </p>
            </div>
            <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => { setMethod("choose"); setCustomAmount(""); }}>
              ← Changer de méthode
            </Button>
          </div>
        )}

        {/* PAYPAL F&F FLOW */}
        {method === "paypal_ff" && (
          <div className="space-y-4">
            {renderAmountSelector(createPaypalFFRecharge)}
            <div className="flex items-center gap-2 p-2 rounded-lg bg-sky-500/10 border border-sky-500/20">
              <CreditCard className="text-sky-400 shrink-0" size={14} />
              <p className="text-xs text-sky-300">
                Vous renseignerez votre ID de transaction PayPal après création. Votre solde sera crédité automatiquement après vérification.
              </p>
            </div>
            <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => { setMethod("choose"); setCustomAmount(""); }}>
              ← Changer de méthode
            </Button>
          </div>
        )}

      </DialogContent>
      {paypalFFDialog && (
        <PayPalFFPaymentDialog
          open={true}
          onOpenChange={(v) => {
            if (!v) {
              setPaypalFFDialog(null);
              handleClose();
            }
          }}
          orderId={paypalFFDialog.orderId}
          amount={paypalFFDialog.amount}
          paypalEmail={paypalFFDialog.email}
          isRecharge
          onVerified={(nb) => {
            if (typeof nb === "number") {
              const stored = localStorage.getItem("plugs_market_user");
              if (stored) {
                try {
                  const u = JSON.parse(stored);
                  u.balance_eur = nb;
                  localStorage.setItem("plugs_market_user", JSON.stringify(u));
                  window.dispatchEvent(new Event("focus"));
                } catch {}
              }
            }
          }}
        />
      )}
    </Dialog>
  );
};

export default RechargeDialog;
