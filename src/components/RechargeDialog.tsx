import { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Copy, Check, Bitcoin, ArrowRight, Clock, CheckCircle2, AlertTriangle, ExternalLink } from "lucide-react";
import { toast } from "sonner";

interface Invoice {
  id: string;
  amount_eur: number;
  btc_amount: string;
  btc_address: string;
  btc_eur_rate: number;
  expires_at: string;
  status: string;
}

const AMOUNTS = [5, 10, 20, 50, 100, 200];

const RechargeDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) => {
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

  const getToken = () => localStorage.getItem("plugs_market_token");

  // Check for pending invoice on open
  useEffect(() => {
    if (!open) return;
    const fetchPending = async () => {
      setLoadingPending(true);
      try {
        const { data } = await supabase.functions.invoke("invoice-api", {
          body: { action: "get_pending", session_token: getToken() },
        });
        if (data?.success && data.invoice) {
          setInvoice(data.invoice);
          setPaymentStatus(data.invoice.status === "detected" ? "detected" : "pending");
          setConfirmations(data.invoice.confirmations || 0);
          if (data.invoice.txid) setTxid(data.invoice.txid);
          setStep("invoice");
        }
      } catch {}
      setLoadingPending(false);
    };
    fetchPending();
  }, [open]);

  const createInvoice = async (amount: number) => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("invoice-api", {
        body: { action: "create_invoice", session_token: getToken(), amount_eur: amount },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de la création de la facture");
        return;
      }
      setInvoice(data.invoice);
      setPaymentStatus("pending");
      setConfirmations(0);
      setStep("invoice");
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  };

  // Poll payment status
  useEffect(() => {
    if (step !== "invoice" || !invoice || paymentStatus === "confirmed" || paymentStatus === "expired") return;

    const checkPayment = async () => {
      try {
        const { data } = await supabase.functions.invoke("invoice-api", {
          body: { action: "check_payment", session_token: getToken(), invoice_id: invoice.id },
        });
        if (data?.success) {
          setPaymentStatus(data.status);
          setConfirmations(data.confirmations || 0);
          if (data.txid) setTxid(data.txid);
          if (data.status === "confirmed") {
            setEurCredited(data.eur_credited || invoice.amount_eur);
            toast.success(`Solde crédité de ${(data.eur_credited || invoice.amount_eur).toFixed(2)}€`);
          }
        }
      } catch {}
    };

    pollRef.current = setInterval(checkPayment, 15000); // every 15s
    checkPayment(); // immediate first check

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [step, invoice, paymentStatus]);

  // Timer
  useEffect(() => {
    if (!invoice?.expires_at || paymentStatus === "confirmed") return;
    const tick = () => {
      const remaining = new Date(invoice.expires_at).getTime() - Date.now();
      if (remaining <= 0) {
        setTimeLeft("Expiré");
        setPaymentStatus("expired");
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
    if (pollRef.current) clearInterval(pollRef.current);
    setStep("select");
    setInvoice(null);
    setPaymentStatus("pending");
    setCustomAmount("");
    setConfirmations(0);
    setTxid(null);
    onOpenChange(false);
  };

  const copyText = (text: string, type: "amount" | "address") => {
    navigator.clipboard.writeText(text);
    if (type === "amount") { setCopied(true); setTimeout(() => setCopied(false), 2000); }
    else { setCopiedAddr(true); setTimeout(() => setCopiedAddr(false), 2000); }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bitcoin className="text-primary" size={22} />
            Recharger mon solde
          </DialogTitle>
          <DialogDescription>
            {step === "select" ? "Sélectionnez le montant à recharger" : "Envoyez le paiement Bitcoin"}
          </DialogDescription>
        </DialogHeader>

        {loadingPending && step === "select" && (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="animate-spin text-primary" size={24} />
          </div>
        )}

        {!loadingPending && step === "select" && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {AMOUNTS.map((a) => (
                <Button
                  key={a}
                  variant="outline"
                  className="h-12 text-base font-bold"
                  onClick={() => createInvoice(a)}
                  disabled={loading}
                >
                  {a}€
                </Button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={10000}
                placeholder="Montant personnalisé (€)"
                className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
              />
              <Button
                onClick={() => {
                  const v = parseFloat(customAmount);
                  if (v >= 1 && v <= 10000) createInvoice(v);
                  else toast.error("Montant entre 1€ et 10 000€");
                }}
                disabled={loading || !customAmount}
              >
                {loading ? <Loader2 className="animate-spin" size={16} /> : <ArrowRight size={16} />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground text-center">
              Le montant sera converti en BTC au cours actuel. Le solde sera crédité automatiquement après 1 confirmation blockchain.
            </p>
          </div>
        )}

        {step === "invoice" && invoice && (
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
                    href={`https://blockstream.info/tx/${txid}`}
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
                    <span className="text-muted-foreground">Cours BTC/EUR</span>
                    <span className="font-mono text-xs">{invoice.btc_eur_rate?.toLocaleString()}€</span>
                  </div>
                </div>

                {/* BTC Amount */}
                <div className="p-3 rounded-xl bg-primary/10 border border-primary/20">
                  <p className="text-xs text-muted-foreground mb-1">Montant BTC à envoyer</p>
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-primary text-lg">{invoice.btc_amount} BTC</span>
                    <Button variant="ghost" size="icon" onClick={() => copyText(invoice.btc_amount, "amount")} className="h-8 w-8">
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                    </Button>
                  </div>
                </div>

                {/* Address */}
                <div className="p-3 rounded-xl bg-card border">
                  <p className="text-xs text-muted-foreground mb-1">Adresse Bitcoin (SegWit)</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs break-all font-mono text-foreground">{invoice.btc_address}</code>
                    <Button variant="ghost" size="icon" onClick={() => copyText(invoice.btc_address, "address")} className="h-8 w-8 shrink-0">
                      {copiedAddr ? <Check size={14} /> : <Copy size={14} />}
                    </Button>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2 rounded-lg bg-yellow-500/10 border border-yellow-500/20">
                  <AlertTriangle className="text-yellow-500 shrink-0" size={14} />
                  <p className="text-xs text-yellow-500">
                    Envoyez exactement le montant indiqué. La vérification est automatique (~15s).
                  </p>
                </div>

                <Button
                  variant="outline"
                  className="w-full text-destructive border-destructive/30 hover:bg-destructive/10"
                  onClick={async () => {
                    try {
                      await supabase.functions.invoke("invoice-api", {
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
    </Dialog>
  );
};

export default RechargeDialog;
