import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Copy, Loader2, ShieldCheck, AlertTriangle, Check } from "lucide-react";
import { toast } from "sonner";
import { invokeWithRetry } from "@/lib/invokeWithRetry";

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

export default function PayPalFFPaymentDialog({
  open, onOpenChange, orderId, amount, paypalEmail, instructions, isRecharge, onVerified,
}: Props) {
  const [txid, setTxid] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const copyEmail = () => {
    try { navigator.clipboard.writeText(paypalEmail); toast.success("Email copié"); } catch {}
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
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await invokeWithRetry("cart-api", {
      body: {
        action: "verify_paypal_ff_payment",
        token,
        order_id: orderId,
        transaction_id: cleaned,
        payer_email: email.trim() || null,
        payer_name: name.trim() || null,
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
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Paiement PayPal Friends & Family</DialogTitle>
          <DialogDescription>
            Montant : <strong>{amount.toFixed(2)} €</strong>
          </DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="py-8 text-center space-y-2">
            <div className="w-14 h-14 rounded-full bg-green-500/15 mx-auto flex items-center justify-center">
              <Check className="text-green-400" size={28} />
            </div>
            <p className="text-sm">Paiement vérifié avec succès.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Step 1 */}
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center font-bold">1</span>
                <p className="font-semibold text-sm">Effectuez le paiement</p>
              </div>
              <p className="text-xs text-muted-foreground">Envoyez le paiement à :</p>
              <div className="flex gap-2">
                <Input readOnly value={paypalEmail} className="font-mono text-xs" />
                <Button type="button" variant="outline" size="icon" onClick={copyEmail}>
                  <Copy size={14} />
                </Button>
              </div>
              <div className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-300">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>Utilisez impérativement l'option <strong>"Proche et Famille"</strong> dans PayPal.</span>
              </div>
              {instructions && (
                <p className="text-[11px] text-muted-foreground whitespace-pre-wrap">{instructions}</p>
              )}
            </div>

            {/* Step 2 */}
            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center font-bold">2</span>
                <p className="font-semibold text-sm">Confirmez le paiement</p>
              </div>
              <div>
                <label className="text-xs font-semibold">ID de transaction PayPal *</label>
                <Input
                  value={txid}
                  onChange={(e) => setTxid(e.target.value)}
                  placeholder="Ex: 1AB23456CD789012E"
                  className="font-mono text-sm uppercase"
                  maxLength={40}
                />
                <p className="text-[10px] text-muted-foreground mt-1">Trouvez-le dans votre historique PayPal</p>
              </div>
              <div>
                <label className="text-xs font-semibold">Votre email PayPal</label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="votre@email.com" />
              </div>
              <div className="relative text-center text-[10px] text-muted-foreground">
                <span className="px-2 bg-background relative z-10">ou</span>
                <div className="absolute inset-x-0 top-1/2 border-t border-border -z-0" />
              </div>
              <div>
                <label className="text-xs font-semibold">Votre nom complet</label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Prénom Nom" />
              </div>
              <p className="text-[10px] text-muted-foreground">* Email ou nom requis pour la vérification</p>
            </div>

            <Button onClick={submit} disabled={loading} className="w-full">
              {loading ? <Loader2 className="animate-spin mr-2" size={16} /> : <ShieldCheck size={16} className="mr-2" />}
              Confirmer le paiement
            </Button>
            <p className="text-center text-[10px] text-muted-foreground">
              Après confirmation, votre {isRecharge ? "solde sera crédité" : "commande sera validée"} automatiquement.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
