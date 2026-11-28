import { useState, useEffect, useRef } from "react";
import { nextPaymentStatus } from "@/lib/crypto/payment-state";
import { useNavigate } from "@/lib/router-compat";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { cartInvoke } from "@/lib/cart/cart-client";
import { invoiceInvoke, invoiceFnFor } from "@/lib/crypto/invoice-client";
import { createBtcpayRecharge } from "@/lib/btcpay/btcpay.functions";
import { openTonPayment } from "@/lib/wallet/ton-link";
import { Loader2, Copy, Check, Bitcoin, ArrowRight, Clock, CheckCircle2, AlertTriangle, ExternalLink, CreditCard, Ticket } from "lucide-react";
import { toast } from "sonner";
import { usePaymentMethods } from "@/hooks/usePaymentMethods";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import PayPalFFPaymentDialog from "@/components/PayPalFFPaymentDialog";

interface Invoice {
  id: string;
  amount_eur: number;
  btc_amount: string;
  btc_address: string;
  btc_eur_rate: number;
  expires_at: string;
  status: string;
  memo?: string;
  payment_link?: string;
}

const AMOUNTS = [5, 10, 20, 50, 100, 200];

const RechargeDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) => {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [rechargeCode, setRechargeCode] = useState("");
  const { isEnabled, loading: pmLoading } = usePaymentMethods();
  const [method, setMethod] = useState<"choose" | "btc" | "ltc" | "eth" | "ton" | "pcs" | "paypal_ff" | "btcpay" | "code">("choose");
  const [paypalFFDialog, setPaypalFFDialog] = useState<{ orderId: string; amount: number; email: string } | null>(null);
  const [step, setStep] = useState<"select" | "invoice">("select");
  const [customAmount, setCustomAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingPending, setLoadingPending] = useState(false);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<"pending" | "detected" | "confirmed" | "expired">("pending");
  const [confirmations, setConfirmations] = useState(0);
  const [eurCredited, setEurCredited] = useState(0);
  const [txid, setTxid] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [timeLeft, setTimeLeft] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const generation = useRef(0);
  const confirmedInvoice = useRef<string | null>(null);
  useEffect(() => { if (!open) generation.current++; }, [open]);

  const getToken = () => localStorage.getItem("plugs_market_token");

  // Check for pending invoice on open
  useEffect(() => {
    if (!open) return;
    let active = true;
    const current = generation.current;
    const fetchPending = async () => {
      setLoadingPending(true);
      try {
        const chains: { code: "btc" | "ltc" | "eth" | "ton"; amount: string; address: string; rate: string }[] = [
          { code: "btc", amount: "btc_amount", address: "btc_address", rate: "btc_eur_rate" },
          { code: "ltc", amount: "ltc_amount", address: "ltc_address", rate: "ltc_eur_rate" },
          { code: "eth", amount: "eth_amount", address: "eth_address", rate: "eth_eur_rate" },
          { code: "ton", amount: "ton_amount", address: "ton_address", rate: "ton_eur_rate" },
        ];
        for (const chain of chains) {
          const { data } = await invoiceInvoke(invoiceFnFor(chain.code), {
            body: { action: "get_pending", session_token: getToken() },
          });
          if (!active || current !== generation.current) return;
          if (data?.success && data.invoice) {
            const inv: any = data.invoice;
            setInvoice({
              ...inv,
              btc_amount: inv[chain.amount] ?? inv.btc_amount,
              btc_address: inv[chain.address] ?? inv.btc_address,
              btc_eur_rate: inv[chain.rate] ?? inv.btc_eur_rate,
            });
            setPaymentStatus(inv.status === "detected" ? "detected" : "pending");
            setConfirmations(inv.confirmations || 0);
            if (inv.txid) setTxid(inv.txid);
            setMethod(chain.code);
            setStep("invoice");
            break;
          }
        }
      } catch {}
      if (active && current === generation.current) setLoadingPending(false);
    };
    fetchPending();
    return () => { active = false; };
  }, [open]);

  const createInvoice = async (amount: number) => {
    const current = ++generation.current;
    setLoading(true);
    const fnName = invoiceFnFor(method);
    try {
      const { data, error } = await invoiceInvoke(fnName, {
        body: { action: "create_invoice", session_token: getToken(), amount_eur: amount },
      });
      if (current !== generation.current) return;
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de la création de la facture");
        return;
      }
      if (method === "ltc") {
        setInvoice({ ...data.invoice, btc_amount: data.invoice.ltc_amount, btc_address: data.invoice.ltc_address, btc_eur_rate: data.invoice.ltc_eur_rate });
      } else if (method === "ton") {
        setInvoice({ ...data.invoice, btc_amount: data.invoice.ton_amount, btc_address: data.invoice.ton_address, btc_eur_rate: data.invoice.ton_eur_rate });
      } else if (method === "eth") {
        setInvoice({ ...data.invoice, btc_amount: data.invoice.eth_amount, btc_address: data.invoice.eth_address, btc_eur_rate: data.invoice.eth_eur_rate });
      } else {
        setInvoice(data.invoice);
      }
      setPaymentStatus("pending");
      setConfirmations(0);
      setStep("invoice");
    } catch {
      if (current !== generation.current) return;
      toast.error("Erreur réseau");
    } finally {
      if (current === generation.current) setLoading(false);
    }
  };

  const startBtcpayRecharge = async (amount: number) => {
    const token = getToken();
    if (!token) { toast.error("Connectez-vous pour recharger"); return; }
    setLoading(true);
    try {
      const res = await createBtcpayRecharge({ data: { session_token: token, amount_eur: amount, return_url: `${window.location.origin}/?tab=profile` } });
      if (!res.success || !res.checkout_link) { toast.error(("error" in res && res.error) || "Erreur BTCPay"); return; }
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



  // Poll payment status
  useEffect(() => {
    if (!open || (method !== "btc" && method !== "ltc" && method !== "eth" && method !== "ton") || step !== "invoice" || !invoice || paymentStatus === "confirmed" || paymentStatus === "expired") return;
    let active = true;
    let inFlight = false;
    const current = generation.current;

    const checkPayment = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const fnName = invoiceFnFor(method);
        const { data } = await invoiceInvoke(fnName, {
          body: { action: "check_payment", session_token: getToken(), invoice_id: invoice.id },
        });
        if (!active || current !== generation.current) return;
        if (data?.success) {
          setPaymentStatus(previous => nextPaymentStatus(previous, data.status));
          setConfirmations(data.confirmations || 0);
          if (data.txid) setTxid(data.txid);
          if (data.status === "confirmed" && confirmedInvoice.current !== invoice.id) {
            confirmedInvoice.current = invoice.id;
            setEurCredited(data.eur_credited || invoice.amount_eur);
            toast.success(`Solde crédité de ${(data.eur_credited || invoice.amount_eur).toFixed(2)}€`);
          }
        }
      } catch {} finally { inFlight = false; }
    };

    pollRef.current = setInterval(checkPayment, 15000);
    checkPayment();

    return () => {
      active = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [open, method, step, invoice, paymentStatus]);

  // Timer
  useEffect(() => {
    if (!invoice?.expires_at || paymentStatus === "confirmed") return;
    const tick = () => {
      const remaining = new Date(invoice.expires_at).getTime() - Date.now();
      if (remaining <= 0) {
        setTimeLeft("Expiré");
        return;
      }
      const m = Math.floor(remaining / 60000);
      const s = Math.floor((remaining % 60000) / 1000);
      setTimeLeft(`${m}:${s.toString().padStart(2, "0")}`);
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [invoice?.expires_at, paymentStatus]);

  const handleClose = () => {
    generation.current++;
    if (pollRef.current) clearInterval(pollRef.current);
    setMethod("choose");
    setStep("select");
    setInvoice(null);
    setPaymentStatus("pending");
    setCustomAmount("");
    setConfirmations(0);
    setTxid(null);
    onOpenChange(false);
  };

  const [copiedMemo, setCopiedMemo] = useState(false);

  const copyText = (text: string, type: "amount" | "address" | "memo") => {
    navigator.clipboard.writeText(text);
    if (type === "amount") { setCopied(true); setTimeout(() => setCopied(false), 2000); }
    else if (type === "memo") { setCopiedMemo(true); setTimeout(() => setCopiedMemo(false), 2000); }
    else { setCopiedAddr(true); setTimeout(() => setCopiedAddr(false), 2000); }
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
            {method === "btc" ? <Bitcoin className="text-primary" size={22} /> :
             method === "pcs" ? <CreditCard className="text-primary" size={22} /> :
             <ArrowRight className="text-primary" size={22} />}
            Recharger mon solde
          </DialogTitle>
          <DialogDescription>
            {method === "choose" ? "Choisissez votre méthode de rechargement" :
             method === "code" ? "Saisissez votre code de rechargement" :
             method === "pcs" ? "Sélectionnez le montant à recharger via PCS" :
             step === "select" ? "Sélectionnez le montant à recharger" : `Envoyez le paiement ${method === "eth" ? "Ethereum" : method === "ltc" ? "Litecoin" : method === "ton" ? "Toncoin" : "Bitcoin"}`}
          </DialogDescription>
        </DialogHeader>

        {/* METHOD CHOOSER */}
        {method === "choose" && !loadingPending && !pmLoading && (
          <div className="space-y-3">
            {isEnabled("btc") && (
              <button
                onClick={() => setMethod("btc")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-orange-500/20 flex items-center justify-center shrink-0">
                  <Bitcoin size={24} className="text-orange-500" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">Bitcoin (BTC)</p>
                  <p className="text-xs text-muted-foreground">Paiement automatique via blockchain</p>
                </div>
              </button>
            )}
            {isEnabled("ltc") && (
              <button
                onClick={() => setMethod("ltc")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-blue-400/20 flex items-center justify-center shrink-0">
                  <span className="text-2xl">Ł</span>
                </div>
                <div>
                  <p className="font-semibold text-foreground">Litecoin (LTC)</p>
                  <p className="text-xs text-muted-foreground">Paiement automatique via blockchain</p>
                </div>
              </button>
            )}
            {isEnabled("eth") && (
              <button
                onClick={() => setMethod("eth")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-indigo-400/20 flex items-center justify-center shrink-0">
                  <span className="text-2xl">Ξ</span>
                </div>
                <div>
                  <p className="font-semibold text-foreground">Ethereum (ETH)</p>
                  <p className="text-xs text-muted-foreground">Paiement automatique via blockchain</p>
                </div>
              </button>
            )}
            {isEnabled("ton") && (
              <button
                onClick={() => setMethod("ton")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-cyan-400/20 flex items-center justify-center shrink-0">
                  <span className="text-2xl">💎</span>
                </div>
                <div>
                  <p className="font-semibold text-foreground">Toncoin (TON)</p>
                  <p className="text-xs text-muted-foreground">Wallet Telegram / Tonkeeper — paiement automatique</p>
                </div>
              </button>
            )}
            {isEnabled("btcpay") && (
              <button
                onClick={() => setMethod("btcpay")}
                className="w-full p-4 rounded-xl bg-card border border-border hover:border-primary/50 transition-all text-left flex items-center gap-4"
              >
                <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                  <Bitcoin size={24} className="text-primary" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">BTCPay (Bitcoin / Lightning)</p>
                  <p className="text-xs text-muted-foreground">Page de paiement sécurisée — crédit automatique</p>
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
            {!isEnabled("btc") && !isEnabled("ltc") && !isEnabled("eth") && !isEnabled("ton") && !isEnabled("pcs") && !isEnabled("paypal_ff") && !isEnabled("btcpay") && (
              <p className="text-center text-sm text-muted-foreground py-6">
                Aucun mode de paiement disponible pour le moment.
              </p>
            )}
          </div>
        )}

        {(loadingPending || pmLoading) && method === "choose" && (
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
              Vous serez redirigé vers la page de paiement BTCPay. Le solde est crédité automatiquement une fois le paiement confirmé.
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

        {/* BTC/LTC FLOW — SELECT */}
        {(method === "btc" || method === "ltc" || method === "eth" || method === "ton") && step === "select" && !loadingPending && (
          <div className="space-y-4">
            {renderAmountSelector(createInvoice)}
            <p className="text-xs text-muted-foreground text-center">
              Le montant sera converti en {method === "ltc" ? "LTC" : method === "eth" ? "ETH" : method === "ton" ? "TON" : "BTC"} au cours actuel. Le solde sera crédité automatiquement après 1 confirmation blockchain.
            </p>
            <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => { setMethod("choose"); setCustomAmount(""); }}>
              ← Changer de méthode
            </Button>
          </div>
        )}

        {loadingPending && (method === "btc" || method === "ltc" || method === "eth" || method === "ton") && step === "select" && (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="animate-spin text-primary" size={24} />
          </div>
        )}

        {/* BTC FLOW — INVOICE */}
        {(method === "btc" || method === "ltc" || method === "eth" || method === "ton") && step === "invoice" && invoice && (
          <div className="space-y-4">
            {/* Status */}
            <div className="flex items-center justify-between">
              <Badge variant={
                paymentStatus === "confirmed" ? "default" :
                paymentStatus === "detected" ? "secondary" :
                paymentStatus === "expired" ? "destructive" : "outline"
              } className="gap-1">
                {paymentStatus === "pending" && <><Clock size={12} /> En attente</>}
                {paymentStatus === "detected" && <><Loader2 size={12} className="animate-spin" /> Détecté ({confirmations} conf.)</>}
                {paymentStatus === "confirmed" && <><CheckCircle2 size={12} /> Confirmé ✓</>}
                {paymentStatus === "expired" && <><AlertTriangle size={12} /> Expiré</>}
              </Badge>
              {paymentStatus !== "confirmed" && paymentStatus !== "expired" && (
                <span className="text-xs text-muted-foreground font-mono">{timeLeft}</span>
              )}
            </div>

            {paymentStatus === "confirmed" ? (
              <div className="text-center py-4 space-y-3">
                <CheckCircle2 className="mx-auto text-green-500" size={48} />
                <p className="text-lg font-bold text-foreground">+{eurCredited.toFixed(2)}€ crédités</p>
                {txid && (
                  <a
                    href={method === "eth" ? `https://etherscan.io/tx/${txid}` : method === "ltc" ? `https://litecoinspace.org/tx/${txid}` : method === "ton" ? `https://tonviewer.com/transaction/${txid}` : `https://blockstream.info/tx/${txid}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary flex items-center justify-center gap-1 hover:underline"
                  >
                    Voir sur la blockchain <ExternalLink size={10} />
                  </a>
                )}
                <Button onClick={handleClose} className="w-full mt-2">Fermer</Button>
              </div>
            ) : paymentStatus === "expired" ? (
              <div className="text-center py-4 space-y-3">
                <AlertTriangle className="mx-auto text-destructive" size={48} />
                <p className="text-sm text-muted-foreground">La facture a expiré. Créez-en une nouvelle.</p>
                <Button onClick={() => { setStep("select"); setInvoice(null); setPaymentStatus("pending"); }}>
                  Nouvelle recharge
                </Button>
              </div>
            ) : (
              <>
                {/* Amount info */}
                <div className="p-3 rounded-xl bg-muted/50 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Montant</span>
                    <span className="font-bold">{invoice.amount_eur.toFixed(2)}€</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Cours {method === "eth" ? "ETH" : method === "ltc" ? "LTC" : method === "ton" ? "TON" : "BTC"}/EUR</span>
                    <span className="font-mono text-xs">{invoice.btc_eur_rate?.toLocaleString()}€</span>
                  </div>
                </div>

                {/* Crypto Amount */}
                <div className="p-3 rounded-xl bg-primary/10 border border-primary/20">
                  <p className="text-xs text-muted-foreground mb-1">Montant {method === "eth" ? "ETH" : method === "ltc" ? "LTC" : method === "ton" ? "TON" : "BTC"} à envoyer</p>
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-primary text-lg">{invoice.btc_amount} {method === "eth" ? "ETH" : method === "ltc" ? "LTC" : method === "ton" ? "TON" : "BTC"}</span>
                    <Button variant="ghost" size="icon" onClick={() => copyText(invoice.btc_amount, "amount")} className="h-8 w-8">
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                    </Button>
                  </div>
                </div>

                {/* Address */}
                <div className="p-3 rounded-xl bg-card border">
                  <p className="text-xs text-muted-foreground mb-1">Adresse {method === "eth" ? "Ethereum" : method === "ltc" ? "Litecoin" : method === "ton" ? "TON" : "Bitcoin"}{method === "btc" || method === "ltc" ? " (SegWit)" : ""}</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs break-all font-mono text-foreground">{invoice.btc_address}</code>
                    <Button variant="ghost" size="icon" onClick={() => copyText(invoice.btc_address, "address")} className="h-8 w-8 shrink-0">
                      {copiedAddr ? <Check size={14} /> : <Copy size={14} />}
                    </Button>
                  </div>
                </div>

                {method === "ton" && invoice.memo && (
                  <>
                    <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30">
                      <p className="text-xs text-muted-foreground mb-1">Commentaire (memo) — OBLIGATOIRE</p>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-sm font-mono font-bold text-foreground">{invoice.memo}</code>
                        <Button variant="ghost" size="icon" onClick={() => copyText(invoice.memo!, "memo")} className="h-8 w-8 shrink-0">
                          <Copy size={14} />
                        </Button>
                      </div>
                    </div>
                    {invoice.payment_link && (
                      <Button className="w-full" onClick={() => openTonPayment(invoice.payment_link!)}>
                        Payer avec Telegram Wallet / Tonkeeper
                      </Button>
                    )}
                  </>
                )}

                <div className="flex items-center gap-2 p-2 rounded-lg bg-yellow-500/10 border border-yellow-500/20">
                  <AlertTriangle className="text-yellow-500 shrink-0" size={14} />
                  <p className="text-xs text-yellow-500">
                    {method === "ton"
                      ? "Envoyez exactement le montant indiqué EN INCLUANT le commentaire (memo), sinon le paiement ne pourra pas être identifié."
                      : "Envoyez exactement le montant indiqué. La vérification est automatique (~15s)."}
                  </p>
                </div>

                <Button
                  variant="outline"
                  className="w-full text-destructive border-destructive/30 hover:bg-destructive/10"
                  onClick={async () => {
                    try {
                      await invoiceInvoke(invoiceFnFor(method), {
                        body: { action: "cancel_invoice", session_token: getToken(), invoice_id: invoice.id },
                      });
                      toast.success("Facture annulée");
                    } catch {}
                    setStep("select");
                    setInvoice(null);
                    setPaymentStatus("pending");
                    setTxid(null);
                  }}
                >
                  Annuler cette facture
                </Button>
              </>
            )}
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
