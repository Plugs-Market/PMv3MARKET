import { useState, useMemo, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Copy,
  Loader2,
  ShieldCheck,
  AlertTriangle,
  Check,
  ExternalLink,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import { cartInvoke } from "@/lib/cart/cart-client";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  amount: number;
  paypalEmail: string;
  instructions?: string | null;
  isRecharge?: boolean;
  onVerified?: (newBalance: number | null) => void;
}

type Step = "pay" | "confirm";

export default function PayPalFFPaymentDialog({
  open, onOpenChange, orderId, amount, paypalEmail, instructions, isRecharge, onVerified,
}: Props) {
  const [step, setStep] = useState<Step>("pay");
  const [txid, setTxid] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [txDate, setTxDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [ipnOnly, setIpnOnly] = useState(false);
  const pollRef = useRef<number | null>(null);

  // Fetch ipn_only flag once the dialog opens.
  useEffect(() => {
    if (!open) return;
    const token = localStorage.getItem("plugs_market_token");
    cartInvoke({ body: { action: "get_paypal_ff_info", token } })
      .then(({ data }) => { if (data?.success) setIpnOnly(!!data.ipn_only); })
      .catch(() => {});
  }, [open]);

  const amountStr = useMemo(() => amount.toFixed(2), [amount]);
  const note = useMemo(
    () => `PM-${orderId.slice(0, 8).toUpperCase()}`,
    [orderId]
  );
  const progress = ipnOnly ? 75 : (step === "pay" ? 50 : 90);

  // Auto-detection poll: when dialog is open & not done, poll the server every 5s
  // to see if IPN already validated the order. Stops on success or close.
  useEffect(() => {
    if (!open || done) {
      if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
      return;
    }
    const token = localStorage.getItem("plugs_market_token");
    const poll = async () => {
      const { data } = await cartInvoke({
        body: { action: "paypal_ff_check_status", token, order_id: orderId },
      });
      if (data?.success && data.status === "payee") {
        setDone(true);
        toast.success(
          data.verified_via === "ipn"
            ? "Paiement détecté automatiquement ✓"
            : isRecharge ? "Solde crédité ✓" : "Paiement validé ✓"
        );
        if (typeof data.new_balance === "number") onVerified?.(data.new_balance);
        setTimeout(() => onOpenChange(false), 1500);
      }
    };
    // First poll quickly, then every 5s
    const t = window.setTimeout(poll, 1500);
    pollRef.current = window.setInterval(poll, 5000);
    return () => {
      window.clearTimeout(t);
      if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
    };
  }, [open, done, orderId, isRecharge, onOpenChange, onVerified]);

  const copy = (val: string, label: string) => {
    try {
      navigator.clipboard.writeText(val);
      toast.success(`${label} copié`);
    } catch {}
  };

  const openPaypal = () => {
    const url = `https://www.paypal.com/myaccount/transfer/homepage/pay`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const submit = async () => {
    const cleaned = txid.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (cleaned.length < 10) {
      toast.error("ID de transaction PayPal invalide (au moins 10 caractères)");
      return;
    }
    if (!email.trim() && !name.trim()) {
      toast.error("Email ou nom PayPal requis");
      return;
    }
    const parsedAmount = Number(txAmount.replace(",", "."));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Montant de la transaction requis");
      return;
    }
    if (parsedAmount + 0.01 < amount) {
      toast.error(`Le montant doit être au moins ${amountStr} €`);
      return;
    }
    if (!txDate) {
      toast.error("Date de la transaction requise");
      return;
    }
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await cartInvoke({
      body: {
        action: "verify_paypal_ff_payment",
        token,
        order_id: orderId,
        transaction_id: cleaned,
        payer_email: email.trim() || null,
        payer_name: name.trim() || null,
        transaction_amount: parsedAmount,
        transaction_date: new Date(txDate).toISOString(),
      },
    });
    setLoading(false);
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur lors de la vérification");
      return;
    }
    setDone(true);
    toast.success(isRecharge ? "Solde crédité ✓" : "Paiement validé ✓");
    if (typeof data.new_balance === "number") onVerified?.(data.new_balance);
    setTimeout(() => onOpenChange(false), 1200);
  };


  return (
    <Dialog open={open} onOpenChange={(o) => !loading && onOpenChange(o)}>
      <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto p-0 gap-0">
        {/* Header */}
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/60">
          <DialogTitle className="text-base font-bold">Paiement PayPal Friends & Family</DialogTitle>
          <DialogDescription className="text-xs">
            Montant à envoyer : <strong className="text-foreground">{amountStr} €</strong>
          </DialogDescription>
          {/* Progress */}
          <div className="mt-3">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
              <span>{ipnOnly ? "En attente de la notification PayPal" : `Étape ${step === "pay" ? "1" : "2"} / 2`}</span>
              <span className="text-primary font-semibold">{progress}%</span>
            </div>
            <div className="h-1 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-primary to-accent transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        </DialogHeader>

        {done ? (
          <div className="py-10 text-center space-y-2 px-5">
            <div className="w-16 h-16 rounded-full bg-green-500/15 mx-auto flex items-center justify-center">
              <Check className="text-green-400" size={32} />
            </div>
            <p className="text-sm font-medium">Paiement vérifié avec succès</p>
            <p className="text-xs text-muted-foreground">
              Votre {isRecharge ? "solde a été crédité" : "commande est validée"}.
            </p>
          </div>
        ) : step === "pay" ? (
          <div className="p-5 space-y-4">
            {/* PayPal Payment card */}
            <div className="rounded-xl border border-border/80 bg-card/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#003087] flex items-center justify-center font-bold text-white text-xs shrink-0">
                    Pay<span className="text-[#009cde]">Pal</span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold leading-tight">PayPal Payment</p>
                    <p className="text-[11px] text-muted-foreground leading-tight truncate max-w-[180px]">{paypalEmail}</p>
                  </div>
                </div>
                <p className="text-sm font-bold">{amountStr} €</p>
              </div>

              <div className="flex gap-2">
                <Input readOnly value={paypalEmail} className="font-mono text-xs h-9 bg-background/50" />
                <Button type="button" variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => copy(paypalEmail, "Email")}>
                  <Copy size={14} />
                </Button>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={openPaypal}
                className="w-full h-10 border-primary/40 text-primary hover:bg-primary/10"
              >
                Ouvrir PayPal <ExternalLink size={14} className="ml-2" />
              </Button>
            </div>

            {/* Warning */}
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
              <div className="flex items-center gap-2 text-amber-300 text-xs font-bold uppercase tracking-wide">
                <AlertTriangle size={14} />
                Ajoutez une note au paiement
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Ajoutez la note ci-dessous pour faciliter la vérification. Utilisez impérativement <strong className="text-foreground">"Proche et Famille"</strong>.
              </p>
              <div className="flex gap-2">
                <Input readOnly value={note} className="font-mono text-xs h-9 bg-background/50" />
                <Button type="button" variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => copy(note, "Note")}>
                  <Copy size={14} />
                </Button>
              </div>
            </div>

            {/* Exact amount */}
            <div className="flex items-center justify-between rounded-xl border border-border/80 bg-card/60 p-3">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                Envoyez le montant exact
              </p>
              <button
                type="button"
                onClick={() => copy(amountStr, "Montant")}
                className="flex items-center gap-2 rounded-md bg-background/70 px-2.5 py-1.5 text-sm font-mono font-bold hover:bg-background"
              >
                {amountStr} € <Copy size={12} />
              </button>
            </div>

            {/* How to pay */}
            <div className="rounded-xl border border-border/80 bg-card/60 p-4 space-y-2">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
                Comment payer
              </p>
              <ol className="space-y-2 text-xs">
                {[
                  "Connectez-vous à votre compte PayPal",
                  `Sélectionnez "Envoyer et demander" puis "Envoyer"`,
                  `Entrez l'adresse e-mail indiquée ci-dessus`,
                  `Sélectionnez "Envoyer à un ami" (Amis et famille)`,
                  `Entrez le montant exact : ${amountStr} €`,
                  `Ajoutez la note "${note}"`,
                  "Complétez le paiement, puis revenez ici pour confirmer.",
                ].map((s, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-5 h-5 rounded-full bg-muted text-muted-foreground text-[10px] flex items-center justify-center shrink-0 font-bold">
                      {i + 1}
                    </span>
                    <span className="text-foreground/85 leading-relaxed">{s}</span>
                  </li>
                ))}
              </ol>
            </div>

            {instructions && (
              <p className="text-[11px] text-muted-foreground whitespace-pre-wrap px-1">{instructions}</p>
            )}

            {/* Auto-detection status */}
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 flex items-start gap-2">
              <Zap size={14} className="text-emerald-400 mt-0.5 shrink-0" />
              <div className="flex-1">
                <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold uppercase tracking-wide">
                  Détection automatique en cours
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400/60" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Dès que PayPal nous notifie de votre paiement, votre commande est validée automatiquement. Aucune saisie nécessaire.
                </p>
              </div>
            </div>

            {!ipnOnly && (
              <Button onClick={() => setStep("confirm")} variant="outline" className="w-full h-11">
                Validation manuelle (si l'auto-détection tarde)
              </Button>
            )}
          </div>
        ) : ipnOnly ? (
          <div className="p-5 text-xs text-muted-foreground">Validation manuelle désactivée par l'administrateur.</div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="rounded-xl border border-border/80 bg-card/60 p-4 space-y-3">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                Confirmer le paiement
              </p>

              <div>
                <label className="text-xs font-semibold">ID de transaction PayPal *</label>
                <Input
                  value={txid}
                  onChange={(e) => setTxid(e.target.value)}
                  placeholder="Ex: 1AB23456CD789012E"
                  className="font-mono text-sm uppercase mt-1"
                  maxLength={40}
                />
                <p className="text-[10px] text-muted-foreground mt-1">
                  Trouvez-le dans votre historique PayPal (Détails de la transaction).
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold">Votre email PayPal</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="votre@email.com"
                  className="mt-1"
                />
              </div>

              <div className="relative text-center text-[10px] text-muted-foreground">
                <span className="px-2 bg-card relative z-10">ou</span>
                <div className="absolute inset-x-0 top-1/2 border-t border-border -z-0" />
              </div>

              <div>
                <label className="text-xs font-semibold">Votre nom complet</label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Prénom Nom"
                  className="mt-1"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60">
                <div>
                  <label className="text-xs font-semibold">Montant envoyé (€) *</label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder={amountStr}
                    className="mt-1 font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold">Date du paiement *</label>
                  <Input
                    type="datetime-local"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>

              <p className="text-[10px] text-muted-foreground">
                * Email ou nom requis. Le montant doit être ≥ <strong>{amountStr} €</strong> et la date doit être postérieure à la création de la commande.
              </p>

            </div>

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setStep("pay")}
                disabled={loading}
                className="flex-1 h-11"
              >
                Retour
              </Button>
              <Button onClick={submit} disabled={loading} className="flex-[2] h-11">
                {loading ? (
                  <Loader2 className="animate-spin mr-2" size={16} />
                ) : (
                  <ShieldCheck size={16} className="mr-2" />
                )}
                Confirmer
              </Button>
            </div>

            <p className="text-center text-[10px] text-muted-foreground">
              Après confirmation, votre {isRecharge ? "solde sera crédité" : "commande sera validée"} automatiquement.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
