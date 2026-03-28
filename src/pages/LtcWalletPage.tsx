import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { ArrowLeft, Wallet, Copy, Send, ArrowDownLeft, RefreshCw, ExternalLink, Euro, ArrowRightLeft, Eye, EyeOff, Key, BookOpen, ChevronDown, ChevronUp, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

interface LtcWalletData {
  address: string;
  created_at: string;
  balance_litoshis: number;
  unconfirmed_litoshis: number;
}

interface Transaction {
  hash: string;
  confirmed: string | null;
  received: string;
  total: number;
  fees: number;
  inputs: { addresses: string[]; output_value: number }[];
  outputs: { addresses: string[]; value: number }[];
}

const LtcWalletPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [wallet, setWallet] = useState<LtcWalletData | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [ltcPrice, setLtcPrice] = useState<{ usd: number; eur: number }>({ usd: 0, eur: 0 });
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [activeView, setActiveView] = useState<"main" | "send" | "receive" | "history" | "convert">("main");
  const [sendAddress, setSendAddress] = useState("");
  const [sendAmount, setSendAmount] = useState("");
  const [convertAmount, setConvertAmount] = useState("");
  const [converting, setConverting] = useState(false);
  const [seedPhrase, setSeedPhrase] = useState<string | null>(null);
  const [showSeed, setShowSeed] = useState(false);
  const [loadingSeed, setLoadingSeed] = useState(false);
  const [privateKey, setPrivateKey] = useState<string | null>(null);
  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [loadingKey, setLoadingKey] = useState(false);
  const [showTuto, setShowTuto] = useState(false);

  const token = localStorage.getItem("plugs_market_token");

  const fetchWallet = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [walletRes, priceRes] = await Promise.all([
        supabase.functions.invoke("ltc-wallet-api", { body: { action: "get_wallet", session_token: token } }),
        supabase.functions.invoke("ltc-wallet-api", { body: { action: "get_price", session_token: token } }),
      ]);
      if (walletRes.data?.success) setWallet(walletRes.data.wallet);
      if (priceRes.data?.success) setLtcPrice(priceRes.data.price);
    } catch {
      toast.error("Erreur lors du chargement du wallet");
    }
    setLoading(false);
  }, [token]);

  const fetchTransactions = useCallback(async () => {
    if (!token) return;
    const { data } = await supabase.functions.invoke("ltc-wallet-api", {
      body: { action: "get_transactions", session_token: token },
    });
    if (data?.success) setTransactions(data.transactions || []);
  }, [token]);

  useEffect(() => {
    if (user) fetchWallet();
  }, [user, fetchWallet]);

  const createWallet = async () => {
    setCreating(true);
    try {
      const { data } = await supabase.functions.invoke("ltc-wallet-api", {
        body: { action: "create_wallet", session_token: token },
      });
      if (data?.success) {
        toast.success("Wallet LTC créé avec succès !");
        if (data.seed_phrase) {
          setSeedPhrase(data.seed_phrase);
          setShowSeed(true);
        }
        await fetchWallet();
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur lors de la création");
    }
    setCreating(false);
  };

  const handleSend = async () => {
    if (!sendAddress.trim() || !sendAmount.trim()) {
      toast.error("Remplissez tous les champs");
      return;
    }
    const litoshis = Math.round(parseFloat(sendAmount) * 1e8);
    if (isNaN(litoshis) || litoshis < 10000) {
      toast.error("Montant invalide (min 0.0001 LTC)");
      return;
    }
    setSending(true);
    try {
      const { data } = await supabase.functions.invoke("ltc-wallet-api", {
        body: { action: "send_ltc", session_token: token, to_address: sendAddress.trim(), amount_litoshis: litoshis },
      });
      if (data?.success) {
        toast.success(`Transaction envoyée ! Hash: ${data.tx_hash?.slice(0, 12)}...`);
        setSendAddress("");
        setSendAmount("");
        setActiveView("main");
        await fetchWallet();
      } else {
        toast.error(data?.error || "Erreur d'envoi");
      }
    } catch {
      toast.error("Erreur lors de l'envoi");
    }
    setSending(false);
  };

  const copyAddress = () => {
    if (wallet?.address) {
      navigator.clipboard.writeText(wallet.address);
      toast.success("Adresse copiée !");
    }
  };

  const fetchSeedPhrase = async () => {
    if (seedPhrase) {
      setShowSeed(!showSeed);
      return;
    }
    setLoadingSeed(true);
    try {
      const { data } = await supabase.functions.invoke("ltc-wallet-api", {
        body: { action: "get_seed", session_token: token },
      });
      if (data?.success) {
        setSeedPhrase(data.seed_phrase);
        setShowSeed(true);
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur lors de la récupération");
    }
    setLoadingSeed(false);
  };

  const copySeed = () => {
    if (seedPhrase) {
      navigator.clipboard.writeText(seedPhrase);
      toast.success("Seed phrase copiée !");
    }
  };

  const fetchPrivateKey = async () => {
    if (privateKey) {
      setShowPrivateKey(!showPrivateKey);
      return;
    }
    setLoadingKey(true);
    try {
      const { data } = await supabase.functions.invoke("ltc-wallet-api", {
        body: { action: "get_private_key", session_token: token },
      });
      if (data?.success) {
        setPrivateKey(data.private_key);
        setShowPrivateKey(true);
      } else {
        toast.error(data?.error || "Erreur");
      }
    } catch {
      toast.error("Erreur lors de la récupération");
    }
    setLoadingKey(false);
  };

  const copyPrivateKey = () => {
    if (privateKey) {
      navigator.clipboard.writeText(privateKey);
      toast.success("Clé privée copiée !");
    }
  };

  const litoshisToLtc = (l: number) => (l / 1e8).toFixed(8);
  const litoshisToFiat = (l: number, rate: number) => ((l / 1e8) * rate).toFixed(2);

  const handleConvert = async () => {
    if (!convertAmount.trim()) {
      toast.error("Entrez un montant");
      return;
    }
    const litoshis = Math.round(parseFloat(convertAmount) * 1e8);
    if (isNaN(litoshis) || litoshis < 10000) {
      toast.error("Montant invalide (min 0.0001 LTC)");
      return;
    }
    if (wallet && litoshis > wallet.balance_litoshis) {
      toast.error("Solde insuffisant");
      return;
    }
    setConverting(true);
    try {
      const { data } = await supabase.functions.invoke("ltc-wallet-api", {
        body: { action: "convert_to_eur", session_token: token, amount_litoshis: litoshis },
      });
      if (data?.success) {
        toast.success(`${data.eur_credited} € crédités sur votre solde EUR !`);
        setConvertAmount("");
        setActiveView("main");
        const stored = localStorage.getItem("plugs_market_user");
        if (stored) {
          try {
            const u = JSON.parse(stored);
            u.balance_eur = data.new_balance_eur;
            localStorage.setItem("plugs_market_user", JSON.stringify(u));
          } catch {}
        }
        await fetchWallet();
      } else {
        toast.error(data?.error || "Erreur de conversion");
      }
    } catch {
      toast.error("Erreur lors de la conversion");
    }
    setConverting(false);
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <p className="text-muted-foreground mb-4">Connectez-vous pour accéder au wallet</p>
          <Button onClick={() => navigate("/")}>Retour</Button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <RefreshCw className="animate-spin text-primary" size={32} />
      </div>
    );
  }

  if (!wallet) {
    return (
      <div className="min-h-screen bg-background">
        <div className="px-4 pt-6 pb-8 max-w-lg mx-auto">
          <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft size={20} />
            <span className="text-sm">Retour</span>
          </button>
          <div className="flex flex-col items-center gap-6 py-12">
            <div className="w-20 h-20 rounded-2xl bg-blue-500/20 flex items-center justify-center">
              <Wallet size={40} className="text-blue-400" />
            </div>
            <h1 className="font-display text-2xl font-bold neon-text">Litecoin Wallet</h1>
            <p className="text-muted-foreground text-center text-sm max-w-xs">
              Créez votre wallet Litecoin pour recevoir et envoyer des LTC directement depuis l'application.
            </p>
            <Button onClick={createWallet} disabled={creating} className="px-8">
              {creating ? <RefreshCw className="animate-spin mr-2" size={16} /> : <Wallet className="mr-2" size={16} />}
              Créer mon Wallet LTC
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── SEND VIEW ──
  if (activeView === "send") {
    return (
      <div className="min-h-screen bg-background">
        <div className="px-4 pt-6 pb-8 max-w-lg mx-auto">
          <button onClick={() => setActiveView("main")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft size={20} />
            <span className="text-sm">Retour</span>
          </button>
          <h2 className="font-display text-xl font-bold neon-text mb-6">Envoyer du Litecoin</h2>
          <div className="space-y-4">
            <div>
              <label className="text-sm text-muted-foreground mb-1 block">Adresse destinataire</label>
              <Input value={sendAddress} onChange={(e) => setSendAddress(e.target.value)} placeholder="LdP8Qox1VAhCz..." className="bg-card" />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1 block">Montant (LTC)</label>
              <Input type="number" step="0.00000001" value={sendAmount} onChange={(e) => setSendAmount(e.target.value)} placeholder="0.1" className="bg-card" />
              {sendAmount && ltcPrice.eur > 0 && (
                <p className="text-xs text-muted-foreground mt-1">≈ {(parseFloat(sendAmount || "0") * ltcPrice.eur).toFixed(2)} EUR</p>
              )}
            </div>
            <div className="text-xs text-muted-foreground p-3 rounded-lg bg-card card-neon-border">
              <p>Solde disponible : {litoshisToLtc(wallet.balance_litoshis)} LTC</p>
              <p>Des frais de réseau seront déduits automatiquement.</p>
            </div>
            <Button onClick={handleSend} disabled={sending} className="w-full">
              {sending ? <RefreshCw className="animate-spin mr-2" size={16} /> : <Send className="mr-2" size={16} />}
              Envoyer
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── RECEIVE VIEW ──
  if (activeView === "receive") {
    return (
      <div className="min-h-screen bg-background">
        <div className="px-4 pt-6 pb-8 max-w-lg mx-auto">
          <button onClick={() => setActiveView("main")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft size={20} />
            <span className="text-sm">Retour</span>
          </button>
          <h2 className="font-display text-xl font-bold neon-text mb-6">Recevoir du Litecoin</h2>
          <div className="flex flex-col items-center gap-6">
            <div className="p-6 rounded-2xl bg-card card-neon-border w-full text-center">
              <p className="text-xs text-muted-foreground mb-3">Votre adresse Litecoin</p>
              <p className="font-mono text-sm text-foreground break-all leading-relaxed">{wallet.address}</p>
              <Button variant="outline" size="sm" onClick={copyAddress} className="mt-4">
                <Copy size={14} className="mr-2" />
                Copier l'adresse
              </Button>
            </div>
            <div className="text-xs text-muted-foreground text-center max-w-xs">
              <p>Envoyez uniquement du Litecoin (LTC) à cette adresse.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── HISTORY VIEW ──
  if (activeView === "history") {
    return (
      <div className="min-h-screen bg-background">
        <div className="px-4 pt-6 pb-8 max-w-lg mx-auto">
          <button onClick={() => setActiveView("main")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft size={20} />
            <span className="text-sm">Retour</span>
          </button>
          <div className="flex items-center justify-between mb-6">
            <h2 className="font-display text-xl font-bold neon-text">Transactions LTC</h2>
            <Button variant="ghost" size="icon" onClick={fetchTransactions}>
              <RefreshCw size={16} />
            </Button>
          </div>
          {transactions.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <p>Aucune transaction</p>
              <Button variant="outline" size="sm" onClick={fetchTransactions} className="mt-3">
                Charger les transactions
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {transactions.map((tx) => {
                const isIncoming = tx.outputs?.some((o) => o.addresses?.includes(wallet.address));
                const amount = isIncoming
                  ? tx.outputs.filter((o) => o.addresses?.includes(wallet.address)).reduce((s, o) => s + o.value, 0)
                  : tx.inputs.filter((i) => i.addresses?.includes(wallet.address)).reduce((s, i) => s + i.output_value, 0);
                return (
                  <div key={tx.hash} className="p-3 rounded-xl bg-card card-neon-border">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        {isIncoming ? <ArrowDownLeft size={14} className="text-green-400" /> : <Send size={14} className="text-red-400" />}
                        <span className="text-sm font-semibold">{isIncoming ? "Reçu" : "Envoyé"}</span>
                      </div>
                      <span className={`text-sm font-mono font-semibold ${isIncoming ? "text-green-400" : "text-red-400"}`}>
                        {isIncoming ? "+" : "-"}{litoshisToLtc(amount)} LTC
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">
                        {tx.confirmed ? new Date(tx.confirmed).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "En attente..."}
                      </span>
                      <a href={`https://blockchair.com/litecoin/transaction/${tx.hash}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── CONVERT VIEW ──
  if (activeView === "convert") {
    const eurEstimate = convertAmount && ltcPrice.eur > 0 ? (parseFloat(convertAmount || "0") * ltcPrice.eur).toFixed(2) : null;
    return (
      <div className="min-h-screen bg-background">
        <div className="px-4 pt-6 pb-8 max-w-lg mx-auto">
          <button onClick={() => setActiveView("main")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft size={20} />
            <span className="text-sm">Retour</span>
          </button>
          <h2 className="font-display text-xl font-bold neon-text mb-6">Convertir LTC → EUR</h2>
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-card card-neon-border">
              <div className="flex items-center gap-3 mb-2">
                <Euro size={18} className="text-primary" />
                <p className="text-sm text-muted-foreground">
                  Vos LTC seront envoyés vers le wallet Plugs Market et le montant équivalent en EUR sera crédité sur votre solde.
                </p>
              </div>
              {ltcPrice.eur > 0 && <p className="text-xs text-muted-foreground">Taux actuel : 1 LTC = {ltcPrice.eur.toLocaleString("fr-FR")} €</p>}
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1 block">Montant à convertir (LTC)</label>
              <Input type="number" step="0.00000001" value={convertAmount} onChange={(e) => setConvertAmount(e.target.value)} placeholder="0.1" className="bg-card" />
              {eurEstimate && <p className="text-sm font-semibold text-primary mt-2">≈ {eurEstimate} € seront crédités</p>}
            </div>
            <div className="text-xs text-muted-foreground p-3 rounded-lg bg-card card-neon-border">
              <p>Solde disponible : {litoshisToLtc(wallet.balance_litoshis)} LTC</p>
              <p>Des frais de réseau seront déduits automatiquement.</p>
            </div>
            <Button onClick={handleConvert} disabled={converting} className="w-full">
              {converting ? <RefreshCw className="animate-spin mr-2" size={16} /> : <ArrowRightLeft className="mr-2" size={16} />}
              Convertir en EUR
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── MAIN VIEW ──
  return (
    <div className="min-h-screen bg-background">
      <div className="px-4 pt-6 pb-8 max-w-lg mx-auto">
        <div className="flex items-center justify-between mb-6">
          <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
            <ArrowLeft size={20} />
            <span className="text-sm">Retour</span>
          </button>
          <Button variant="ghost" size="icon" onClick={fetchWallet}>
            <RefreshCw size={16} />
          </Button>
        </div>

        {/* Balance Card */}
        <div className="p-6 rounded-2xl bg-card card-neon-border neon-glow mb-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center">
              <Wallet size={20} className="text-blue-400" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Litecoin Wallet</p>
              <p className="font-display text-2xl font-bold neon-text">
                {litoshisToLtc(wallet.balance_litoshis)} <span className="text-base text-muted-foreground">LTC</span>
              </p>
            </div>
          </div>
          {ltcPrice.eur > 0 && (
            <p className="text-sm text-muted-foreground">
              ≈ {litoshisToFiat(wallet.balance_litoshis, ltcPrice.eur)} EUR / {litoshisToFiat(wallet.balance_litoshis, ltcPrice.usd)} USD
            </p>
          )}
          {wallet.unconfirmed_litoshis !== 0 && (
            <p className="text-xs text-yellow-400 mt-1">En attente : {litoshisToLtc(Math.abs(wallet.unconfirmed_litoshis))} LTC</p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-4 gap-3 mb-6">
          <button onClick={() => setActiveView("send")} className="p-4 rounded-xl bg-card card-neon-border flex flex-col items-center gap-2 hover:neon-glow transition-shadow">
            <Send size={20} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">Envoyer</span>
          </button>
          <button onClick={() => setActiveView("receive")} className="p-4 rounded-xl bg-card card-neon-border flex flex-col items-center gap-2 hover:neon-glow transition-shadow">
            <ArrowDownLeft size={20} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">Recevoir</span>
          </button>
          <button onClick={() => setActiveView("convert")} className="p-4 rounded-xl bg-card card-neon-border flex flex-col items-center gap-2 hover:neon-glow transition-shadow">
            <Euro size={20} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">Convertir</span>
          </button>
          <button onClick={() => { setActiveView("history"); fetchTransactions(); }} className="p-4 rounded-xl bg-card card-neon-border flex flex-col items-center gap-2 hover:neon-glow transition-shadow">
            <ExternalLink size={20} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">Historique</span>
          </button>
        </div>

        {/* Address Preview */}
        <div className="p-4 rounded-xl bg-card card-neon-border">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-muted-foreground">Adresse LTC</p>
            <button onClick={copyAddress} className="text-primary hover:underline text-xs flex items-center gap-1">
              <Copy size={12} />
              Copier
            </button>
          </div>
          <p className="font-mono text-xs text-foreground break-all">{wallet.address}</p>
        </div>

        {/* Seed Phrase Backup */}
        <div className="p-4 rounded-xl bg-card card-neon-border mt-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Shield size={14} className="text-green-400" />
              <p className="text-xs text-muted-foreground">Seed phrase (récupération)</p>
            </div>
            <button onClick={fetchSeedPhrase} disabled={loadingSeed} className="text-primary hover:underline text-xs flex items-center gap-1">
              {loadingSeed ? (
                <RefreshCw size={12} className="animate-spin" />
              ) : showSeed ? (
                <><EyeOff size={12} /> Masquer</>
              ) : (
                <><Eye size={12} /> Afficher</>
              )}
            </button>
          </div>
          {showSeed && seedPhrase ? (
            <div>
              <div className="grid grid-cols-3 gap-2 mt-2">
                {seedPhrase.split(" ").map((word, i) => (
                  <div key={i} className="bg-muted/30 border border-primary/20 rounded-lg px-2 py-1 text-center">
                    <span className="text-[10px] text-muted-foreground mr-1">{i + 1}.</span>
                    <span className="text-xs font-mono text-green-400">{word}</span>
                  </div>
                ))}
              </div>
              <button onClick={copySeed} className="text-primary hover:underline text-xs flex items-center gap-1 mt-3">
                <Copy size={12} />
                Copier la seed phrase
              </button>
              <p className="text-xs text-destructive mt-2">⚠️ Ne partagez jamais votre seed phrase. Notez-la sur papier et conservez-la en lieu sûr.</p>
            </div>
          ) : (
            <p className="font-mono text-xs text-muted-foreground">•••• •••• •••• •••• •••• ••••</p>
          )}
        </div>

        {/* Private Key Backup */}
        <div className="p-4 rounded-xl bg-card card-neon-border mt-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Key size={14} className="text-yellow-400" />
              <p className="text-xs text-muted-foreground">Clé privée (avancé)</p>
            </div>
            <button onClick={fetchPrivateKey} disabled={loadingKey} className="text-primary hover:underline text-xs flex items-center gap-1">
              {loadingKey ? (
                <RefreshCw size={12} className="animate-spin" />
              ) : showPrivateKey ? (
                <><EyeOff size={12} /> Masquer</>
              ) : (
                <><Eye size={12} /> Afficher</>
              )}
            </button>
          </div>
          {showPrivateKey && privateKey ? (
            <div>
              <p className="font-mono text-xs text-yellow-400 break-all">{privateKey}</p>
              <button onClick={copyPrivateKey} className="text-primary hover:underline text-xs flex items-center gap-1 mt-2">
                <Copy size={12} />
                Copier la clé
              </button>
            </div>
          ) : (
            <p className="font-mono text-xs text-muted-foreground">••••••••••••••••••••</p>
          )}
        </div>

        {/* Restore Tutorial */}
        <div className="p-4 rounded-xl bg-card card-neon-border mt-4">
          <button onClick={() => setShowTuto(!showTuto)} className="flex items-center justify-between w-full">
            <div className="flex items-center gap-2">
              <BookOpen size={14} className="text-primary" />
              <p className="text-xs font-semibold text-foreground">Restaurer sur une app externe</p>
            </div>
            {showTuto ? <ChevronUp size={14} className="text-muted-foreground" /> : <ChevronDown size={14} className="text-muted-foreground" />}
          </button>
          {showTuto && (
            <div className="mt-3 space-y-3 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">Méthode 1 : Restauration par Seed Phrase (recommandé)</p>
              <div className="space-y-2">
                <div className="flex gap-2">
                  <span className="text-primary font-bold">1.</span>
                  <p>Téléchargez <span className="text-foreground font-semibold">Litewallet</span> ou <span className="text-foreground font-semibold">Trust Wallet</span> (iOS / Android)</p>
                </div>
                <div className="flex gap-2">
                  <span className="text-primary font-bold">2.</span>
                  <p>Choisissez <span className="text-foreground font-semibold">"Importer un portefeuille"</span> ou <span className="text-foreground font-semibold">"Restaurer"</span></p>
                </div>
                <div className="flex gap-2">
                  <span className="text-primary font-bold">3.</span>
                  <p>Collez vos <span className="text-foreground font-semibold">12 mots</span> de la seed phrase</p>
                </div>
                <div className="flex gap-2">
                  <span className="text-primary font-bold">4.</span>
                  <p>L'application synchronisera automatiquement votre solde depuis la blockchain Litecoin</p>
                </div>
              </div>

              <div className="border-t border-primary/10 pt-3">
                <p className="font-semibold text-foreground">Méthode 2 : Import par Clé Privée</p>
                <div className="space-y-2 mt-2">
                  <div className="flex gap-2">
                    <span className="text-primary font-bold">1.</span>
                    <p>Dans l'application, choisissez <span className="text-foreground font-semibold">"Importer"</span> via <span className="text-foreground font-semibold">"Clé privée"</span></p>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-primary font-bold">2.</span>
                    <p>Collez votre <span className="text-foreground font-semibold">clé privée</span> (section "Avancé" ci-dessus)</p>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-primary/20">
                <p className="text-foreground font-semibold mb-1">📱 Apps compatibles :</p>
                <p>• <span className="text-foreground">Litewallet</span> — iOS & Android (officiel Litecoin)</p>
                <p>• <span className="text-foreground">Electrum-LTC</span> — Desktop & Android (seed BIP39)</p>
                <p>• <span className="text-foreground">Trust Wallet</span> — iOS & Android (seed 12 mots)</p>
              </div>
              <p className="text-destructive">⚠️ N'importez votre seed / clé que sur des applications officielles et vérifiées.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LtcWalletPage;
