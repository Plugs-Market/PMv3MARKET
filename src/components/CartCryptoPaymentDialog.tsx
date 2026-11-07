import { useEffect, useRef, useState } from "react";
import { nextPaymentStatus } from "@/lib/crypto/payment-state";
import { useNavigate } from "@/lib/router-compat";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { invoiceInvoke } from "@/lib/crypto/invoice-client";
import { openTonPayment } from "@/lib/wallet/ton-link";
import { Loader2, Copy, Check, Bitcoin, Clock, CheckCircle2, AlertTriangle, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { invokeSupportTickets, uploadTicketImage as uploadTicketImageApi } from "@/lib/tickets/support-tickets-client";

type CryptoMethod = "btc" | "ltc" | "eth" | "ton";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  method: CryptoMethod;
  orderId: string;
  amountEur: number;
}

interface Invoice {
  id: string;
  amount_eur: number;
  crypto_amount: string;
  crypto_address: string;
  eur_rate: number;
  expires_at: string;
  memo?: string;
  payment_link?: string;
}

const fnFor = (m: CryptoMethod) =>
  m === "ltc" ? "ltc-invoice-api" : m === "eth" ? "eth-invoice-api" : m === "ton" ? "ton-invoice-api" : "invoice-api";

const CartCryptoPaymentDialog = ({ open, onOpenChange, method, orderId, amountEur }: Props) => {
  const navigate = useNavigate();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<"pending" | "detected" | "confirmed" | "expired">("pending");
  const [confirmations, setConfirmations] = useState(0);
  const [txid, setTxid] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [timeLeft, setTimeLeft] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const createdRef = useRef(false);
  const generation = useRef(0);
  const confirmedInvoice = useRef<string | null>(null);
  useEffect(() => { if (!open) { generation.current++; createdRef.current = false; } }, [open]);

  const getToken = () => localStorage.getItem("plugs_market_token");
  const ticker = method === "ltc" ? "LTC" : method === "eth" ? "ETH" : method === "ton" ? "TON" : "BTC";
  const fullName = method === "ltc" ? "Litecoin" : method === "eth" ? "Ethereum" : method === "ton" ? "Toncoin" : "Bitcoin";

  // Create invoice once when dialog opens
  useEffect(() => {
    if (!open || createdRef.current) return;
    createdRef.current = true;
    setLoading(true);
    const current = ++generation.current;
    (async () => {
      try {
        const { data, error } = await invoiceInvoke(fnFor(method) as any, {
          body: {
            action: "create_invoice",
            session_token: getToken(),
            amount_eur: amountEur,
            pending_order_id: orderId,
          },
        });
        if (current !== generation.current) return;
        if (error || !data?.success) {
          toast.error(data?.error || "Erreur lors de la création de la facture");
          onOpenChange(false);
          return;
        }
        const inv = data.invoice;
        setInvoice({
          id: inv.id,
          amount_eur: inv.amount_eur,
          crypto_amount: method === "ltc" ? inv.ltc_amount : method === "eth" ? inv.eth_amount : method === "ton" ? inv.ton_amount : inv.btc_amount,
          crypto_address: method === "ltc" ? inv.ltc_address : method === "eth" ? inv.eth_address : method === "ton" ? inv.ton_address : inv.btc_address,
          eur_rate: method === "ltc" ? inv.ltc_eur_rate : method === "eth" ? inv.eth_eur_rate : method === "ton" ? inv.ton_eur_rate : inv.btc_eur_rate,
          expires_at: inv.expires_at,
          memo: inv.memo,
          payment_link: inv.payment_link,
        });
      } catch {
        if (current !== generation.current) return;
        toast.error("Erreur réseau");
        onOpenChange(false);
      } finally {
        if (current === generation.current) setLoading(false);
      }
    })();
  }, [open, method, amountEur, orderId, onOpenChange]);

  // Poll status
  useEffect(() => {
    if (!open || !invoice || paymentStatus === "confirmed" || paymentStatus === "expired") return;
    let active = true;
    let inFlight = false;
    const current = generation.current;
    const check = async () => {
      if (inFlight || !active) return;
      inFlight = true;
      try {
        const { data } = await invoiceInvoke(fnFor(method) as any, {
          body: { action: "check_payment", session_token: getToken(), invoice_id: invoice.id },
        });
        if (!active || current !== generation.current) return;
        if (data?.success) {
          setPaymentStatus(previous => nextPaymentStatus(previous, data.status));
          setConfirmations(data.confirmations || 0);
          if (data.txid) setTxid(data.txid);
          if (data.status === "confirmed" && confirmedInvoice.current !== invoice.id) {
            confirmedInvoice.current = invoice.id;
            toast.success("Commande payée et validée ! 🎉");
          }
        }
      } catch {} finally { inFlight = false; }
    };
    pollRef.current = setInterval(check, 15000);
    check();
    return () => {
      active = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [open, invoice, paymentStatus, method]);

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
    createdRef.current = false;
    setInvoice(null);
    setPaymentStatus("pending");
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
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bitcoin className="text-primary" size={22} />
            Paiement {fullName}
          </DialogTitle>
          <DialogDescription>
            Envoyez le paiement pour valider votre commande
          </DialogDescription>
        </DialogHeader>

        {loading || !invoice ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="animate-spin text-primary" size={24} />
          </div>
        ) : (
          <div className="space-y-4">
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
                <p className="text-lg font-bold text-foreground">Commande validée</p>
                <p className="text-sm text-muted-foreground">Votre commande de {invoice.amount_eur.toFixed(2)}€ a été payée.</p>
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
                <Button
                  onClick={async () => {
                    // Auto-create the support ticket for this order and open it directly.
                    try {
                      await invokeSupportTickets({
                        body: { action: "create_ticket", session_token: getToken(), order_id: orderId },
                      });
                    } catch {}
                    handleClose();
                    navigate(`/?tab=contact&orders=1&ticket=${orderId}`, { replace: true });
                  }}
                  className="w-full mt-2"
                >
                  Ouvrir mon ticket
                </Button>
              </div>
            ) : paymentStatus === "expired" ? (
              <div className="text-center py-4 space-y-3">
                <AlertTriangle className="mx-auto text-destructive" size={48} />
                <p className="text-sm text-muted-foreground">
                  La facture a expiré. Votre commande reste en attente — vous pouvez la rééssayer depuis vos commandes.
                </p>
                <Button onClick={handleClose} className="w-full">Fermer</Button>
              </div>
            ) : (
              <>
                <div className="p-3 rounded-xl bg-muted/50 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Montant</span>
                    <span className="font-bold">{invoice.amount_eur.toFixed(2)}€</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Cours {ticker}/EUR</span>
                    <span className="font-mono text-xs">{invoice.eur_rate?.toLocaleString()}€</span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-primary/10 border border-primary/20">
                  <p className="text-xs text-muted-foreground mb-1">Montant {ticker} à envoyer</p>
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-primary text-lg">{invoice.crypto_amount} {ticker}</span>
                    <Button variant="ghost" size="icon" onClick={() => copyText(invoice.crypto_amount, "amount")} className="h-8 w-8">
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                    </Button>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-card border">
                  <p className="text-xs text-muted-foreground mb-1">Adresse {fullName}{method === "btc" || method === "ltc" ? " (SegWit)" : ""}</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs break-all font-mono text-foreground">{invoice.crypto_address}</code>
                    <Button variant="ghost" size="icon" onClick={() => copyText(invoice.crypto_address, "address")} className="h-8 w-8 shrink-0">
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
                        <Button variant="ghost" size="icon" onClick={() => copyText(invoice.memo!, "amount")} className="h-8 w-8 shrink-0">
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
                      : "Envoyez exactement le montant indiqué. Vérification automatique (~15s)."}
                  </p>
                </div>

                <Button variant="outline" className="w-full" onClick={handleClose}>
                  Payer plus tard
                </Button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CartCryptoPaymentDialog;
