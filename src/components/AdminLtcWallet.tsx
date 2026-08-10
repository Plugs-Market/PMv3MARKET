import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Wallet, ArrowLeft, Eye, EyeOff, Trash2, Loader2, Copy, Check, BookOpen, ChevronDown, ChevronUp, AlertTriangle, Plus, List, ArrowDownLeft, ArrowUpRight, RefreshCw, ExternalLink, Users, Send } from "lucide-react";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { ltcWalletInvoke } from "@/lib/wallet/wallet-admin-client";

interface WalletInfo { address: string; public_key: string; has_seed: boolean; created_at: string; }
interface WalletSecrets { mnemonic: string; private_key: string; public_key: string; address: string; }

const AdminLtcWallet = ({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) => {
  const { user } = useAuth();
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [secrets, setSecrets] = useState<WalletSecrets | null>(null);
  const [newWalletSecrets, setNewWalletSecrets] = useState<WalletSecrets | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addresses, setAddresses] = useState<{ index: number; path: string; address: string; type: string }[]>([]);
  const [showAddresses, setShowAddresses] = useState(false);
  const [loadingAddresses, setLoadingAddresses] = useState(false);
  const [addressFilter, setAddressFilter] = useState<"receiving" | "change">("receiving");
  const [transactions, setTransactions] = useState<any[]>([]);
  const [showTransactions, setShowTransactions] = useState(false);
  const [loadingTxs, setLoadingTxs] = useState(false);
  const [tipHeight, setTipHeight] = useState(0);
  const [siteInvoices, setSiteInvoices] = useState<any[]>([]);
  const [showSiteInvoices, setShowSiteInvoices] = useState(false);
  const [loadingSiteInvoices, setLoadingSiteInvoices] = useState(false);
  const [balance, setBalance] = useState<{ total_sats: number; total_ltc: string; ltc_eur_rate: number; total_eur: number | null; scanned_addresses: number } | null>(null);
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawAddr, setWithdrawAddr] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawFeeRate, setWithdrawFeeRate] = useState("5");
  const [withdrawing, setWithdrawing] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const getToken = () => localStorage.getItem("plugs_market_token");

  const invoke = (action: string, extra: Record<string, unknown> = {}) =>
    ltcWalletInvoke({ body: { action, session_token: getToken(), ...extra } });

  const fetchWallet = async () => {
    setLoading(true);
    try {
      const { data } = await invoke("get_wallet");
      if (data?.success) setWallet(data.wallet);
    } catch { toast.error("Erreur de chargement"); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchWallet(); }, []);

  const fetchBalance = async () => {
    setLoadingBalance(true);
    try {
      const { data } = await invoke("get_balance", { force_refresh: true });
      if (data?.success) setBalance(data.balance);
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur"); }
    finally { setLoadingBalance(false); }
  };

  useEffect(() => { if (wallet) fetchBalance(); }, [wallet]);

  const handleWithdraw = async () => {
    if (!withdrawAddr.startsWith("ltc1")) { toast.error("Adresse invalide (doit commencer par ltc1)"); return; }
    const amountSats = parseInt(withdrawAmount);
    if (!amountSats || amountSats < 546) { toast.error("Montant minimum : 546 litoshis"); return; }
    if (!adminPassword) { toast.error("Mot de passe requis"); return; }
    setWithdrawing(true);
    try {
      const { data } = await invoke("withdraw", { destination: withdrawAddr.trim(), amount_sats: amountSats, fee_rate: parseInt(withdrawFeeRate) || 5, admin_password: adminPassword });
      if (!data?.success) toast.error(data?.error || "Erreur");
      else {
        toast.success(`TX envoyée ! TXID: ${data.txid.slice(0, 16)}...`);
        setShowWithdraw(false); setConfirmWithdraw(false); setWithdrawAddr(""); setWithdrawAmount(""); setAdminPassword("");
        fetchBalance();
      }
    } catch { toast.error("Erreur"); }
    finally { setWithdrawing(false); }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const { data } = await invoke("generate_wallet");
      if (!data?.success) toast.error(data?.error || "Erreur");
      else { setNewWalletSecrets(data.wallet); toast.success("Wallet Litecoin créé !"); await fetchWallet(); }
    } catch { toast.error("Erreur"); }
    finally { setGenerating(false); }
  };

  const handleReveal = async () => {
    setRevealing(true);
    try {
      const { data } = await invoke("reveal_seed");
      if (!data?.success) toast.error(data?.error || "Erreur");
      else { setSecrets(data.secrets); setShowSecrets(true); }
    } catch { toast.error("Erreur"); }
    finally { setRevealing(false); }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const { data } = await invoke("delete_wallet");
      if (!data?.success) toast.error(data?.error || "Erreur");
      else { toast.success("Wallet supprimé"); setWallet(null); setSecrets(null); setNewWalletSecrets(null); setShowSecrets(false); setConfirmDelete(false); }
    } catch { toast.error("Erreur"); }
    finally { setDeleting(false); }
  };

  const handleListAddresses = async () => {
    setLoadingAddresses(true);
    try {
      const { data } = await invoke("list_addresses", { count: 20 });
      if (data?.success) { setAddresses(data.addresses); setShowAddresses(true); }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur"); }
    finally { setLoadingAddresses(false); }
  };

  const handleListTransactions = async () => {
    setLoadingTxs(true);
    try {
      const { data } = await invoke("list_transactions", { force_refresh: true });
      if (data?.success) { setTransactions(data.transactions || []); setTipHeight(data.tip_height || 0); setShowTransactions(true); }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur"); }
    finally { setLoadingTxs(false); }
  };

  const handleListSiteInvoices = async () => {
    setLoadingSiteInvoices(true);
    try {
      const { data } = await invoke("list_site_invoices");
      if (data?.success) { setSiteInvoices(data.invoices || []); setShowSiteInvoices(true); }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur"); }
    finally { setLoadingSiteInvoices(false); }
  };

  const formatDate = (ts: number | null) => {
    if (!ts) return "En attente...";
    return new Date(ts * 1000).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  const getConfirmationBadge = (confirmations: number, confirmed: boolean) => {
    if (!confirmed) return <Badge variant="outline" className="text-yellow-400 border-yellow-400/30 bg-yellow-400/10 text-[10px]">Non confirmé</Badge>;
    if (confirmations < 3) return <Badge variant="outline" className="text-orange-400 border-orange-400/30 bg-orange-400/10 text-[10px]">{confirmations} conf.</Badge>;
    if (confirmations < 6) return <Badge variant="outline" className="text-blue-400 border-blue-400/30 bg-blue-400/10 text-[10px]">{confirmations} conf.</Badge>;
    return <Badge variant="outline" className="text-green-400 border-green-400/30 bg-green-400/10 text-[10px]">{confirmations}+ conf. ✓</Badge>;
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    toast.success(`${label} copié`);
    setTimeout(() => setCopied(null), 2000);
  };

  const CopyButton = ({ text, label }: { text: string; label: string }) => (
    <button onClick={() => copyToClipboard(text, label)} className="ml-2 text-muted-foreground hover:text-primary transition-colors">
      {copied === label ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
    </button>
  );

  const SecretField = ({ label, value }: { label: string; value: string }) => (
    <div className="p-3 rounded-lg bg-background/50 border border-border">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{label}</span>
        <CopyButton text={value} label={label} />
      </div>
      <p className="text-xs font-mono text-foreground break-all leading-relaxed">{value}</p>
    </div>
  );

  if (user?.grade !== "Admin") return null;

  return (
    <AdminFixedPage
      disabled={embedded}
      header={
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
          <Wallet className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Litecoin Wallet</h2>
        </div>
      }
    >

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="animate-spin text-primary" size={24} /></div>
      ) : !wallet ? (
        <div className="space-y-6">
          {newWalletSecrets ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-yellow-500/10 border border-yellow-500/30 flex gap-3">
                <AlertTriangle size={20} className="text-yellow-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-yellow-400">⚠️ SAUVEGARDEZ CES INFORMATIONS MAINTENANT</p>
                  <p className="text-xs text-yellow-400/80 mt-1">La phrase de récupération et la clé privée ne seront plus affichées automatiquement.</p>
                </div>
              </div>
              <SecretField label="Phrase de récupération (24 mots)" value={newWalletSecrets.mnemonic} />
              <SecretField label="Clé privée (hex)" value={newWalletSecrets.private_key} />
              <SecretField label="Clé publique" value={newWalletSecrets.public_key} />
              <SecretField label="Adresse Litecoin (SegWit)" value={newWalletSecrets.address} />
              <Button onClick={() => setNewWalletSecrets(null)} className="w-full">J'ai sauvegardé mes clés</Button>
            </div>
          ) : (
            <div className="text-center py-8 space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-primary/20 flex items-center justify-center mx-auto">
                <Wallet size={32} className="text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Aucun wallet LTC configuré</p>
                <p className="text-xs text-muted-foreground mt-1">Créez un portefeuille Litecoin HD (BIP84 SegWit) pour recevoir et envoyer des paiements.</p>
              </div>
              <Button onClick={handleGenerate} disabled={generating} className="w-full">
                {generating ? <Loader2 className="animate-spin mr-2" size={16} /> : <Plus size={16} className="mr-2" />}
                Créer un nouveau wallet LTC
              </Button>
            </div>
          )}
          <TutorialSection showTutorial={showTutorial} setShowTutorial={setShowTutorial} />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Wallet info */}
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              <span className="text-sm font-semibold text-green-400">Wallet LTC actif</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground uppercase tracking-wide">Adresse Litecoin</span>
              <div className="flex items-center gap-1 mt-1">
                <p className="text-sm font-mono text-foreground break-all">{wallet.address}</p>
                <CopyButton text={wallet.address} label="Adresse" />
              </div>
            </div>
            <div>
              <span className="text-xs text-muted-foreground uppercase tracking-wide">Clé publique</span>
              <div className="flex items-center gap-1 mt-1">
                <p className="text-xs font-mono text-muted-foreground break-all">{wallet.public_key}</p>
                <CopyButton text={wallet.public_key} label="Clé publique" />
              </div>
            </div>
          </div>

          {/* Balance */}
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground">💰 Solde du wallet</span>
              <Button variant="ghost" size="sm" onClick={fetchBalance} disabled={loadingBalance} className="h-7 px-2">
                {loadingBalance ? <Loader2 className="animate-spin" size={14} /> : <RefreshCw size={14} />}
              </Button>
            </div>
            {loadingBalance && !balance ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="animate-spin text-primary" size={20} />
                <span className="text-xs text-muted-foreground ml-2">Scan des adresses...</span>
              </div>
            ) : balance ? (
              <div className="space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-primary font-mono">{balance.total_ltc}</span>
                  <span className="text-sm text-muted-foreground">LTC</span>
                </div>
                {balance.total_eur !== null && (
                  <div className="flex items-baseline gap-2">
                    <span className="text-lg font-semibold text-foreground">{balance.total_eur.toLocaleString("fr-FR", { minimumFractionDigits: 2 })} €</span>
                  </div>
                )}
                {balance.ltc_eur_rate > 0 && (
                  <div className="text-[10px] text-muted-foreground">
                    1 LTC = {balance.ltc_eur_rate.toLocaleString("fr-FR")} € • {balance.scanned_addresses} adresses scannées
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Impossible de charger le solde</p>
            )}
          </div>

          {/* Withdraw */}
          <div className="space-y-3">
            {!showWithdraw ? (
              <Button variant="outline" onClick={() => setShowWithdraw(true)} className="w-full">
                <Send size={16} className="mr-2" /> Retirer des LTC
              </Button>
            ) : (
              <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground">🔄 Retrait Litecoin</span>
                  <Button variant="ghost" size="sm" onClick={() => { setShowWithdraw(false); setConfirmWithdraw(false); }} className="h-7 px-2 text-xs">Annuler</Button>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground uppercase tracking-wide mb-1 block">Adresse destination (ltc1...)</label>
                    <Input value={withdrawAddr} onChange={e => setWithdrawAddr(e.target.value)} placeholder="ltc1q..." className="font-mono text-xs" />
                    {wallet?.address ? (
                      <Button type="button" variant="outline" size="sm" className="mt-2 w-full" onClick={() => setWithdrawAddr(wallet.address)}>
                        Consolider vers l'adresse principale
                      </Button>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-muted-foreground uppercase tracking-wide mb-1 block">Montant (litoshis)</label>
                      <Input type="number" value={withdrawAmount} onChange={e => setWithdrawAmount(e.target.value)} placeholder="100000" min={546} />
                      {withdrawAmount && balance?.ltc_eur_rate ? (
                        <p className="text-[10px] text-muted-foreground mt-1">≈ {((parseInt(withdrawAmount) / 1e8) * balance.ltc_eur_rate).toFixed(2)} €</p>
                      ) : null}
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground uppercase tracking-wide mb-1 block">Frais (lit/vB)</label>
                      <Input type="number" value={withdrawFeeRate} onChange={e => setWithdrawFeeRate(e.target.value)} placeholder="5" min={1} />
                    </div>
                  </div>
                  {balance && (
                    <p className="text-[10px] text-muted-foreground">
                      Solde disponible : {balance.total_sats.toLocaleString("fr-FR")} litoshis ({balance.total_ltc} LTC)
                    </p>
                  )}
                </div>

                {!confirmWithdraw ? (
                  <Button onClick={() => setConfirmWithdraw(true)} disabled={!withdrawAddr || !withdrawAmount || parseInt(withdrawAmount) < 546} className="w-full">
                    <Send size={16} className="mr-2" /> Vérifier le retrait
                  </Button>
                ) : (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-yellow-500/10 border border-yellow-500/30 flex gap-2">
                      <AlertTriangle size={16} className="text-yellow-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-yellow-400">⚠️ CONFIRMER LE RETRAIT</p>
                        <p className="text-[10px] text-yellow-400/80 mt-1">
                          Envoyer <strong>{parseInt(withdrawAmount).toLocaleString("fr-FR")} litoshis</strong> vers <span className="font-mono">{withdrawAddr.slice(0, 12)}...{withdrawAddr.slice(-6)}</span>
                        </p>
                        <p className="text-[10px] text-yellow-400/60 mt-0.5">Cette opération est irréversible.</p>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground uppercase tracking-wide mb-1 block">🔒 Mot de passe administrateur</label>
                      <Input type="password" value={adminPassword} onChange={e => setAdminPassword(e.target.value)} placeholder="Entrez votre mot de passe" autoComplete="current-password" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="outline" onClick={() => { setConfirmWithdraw(false); setAdminPassword(""); }} disabled={withdrawing}>Annuler</Button>
                      <Button variant="destructive" onClick={handleWithdraw} disabled={withdrawing || !adminPassword}>
                        {withdrawing ? <Loader2 className="animate-spin mr-2" size={16} /> : null} Confirmer
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Secrets */}
          {showSecrets && secrets ? (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 flex gap-2">
                <AlertTriangle size={16} className="text-destructive shrink-0 mt-0.5" />
                <p className="text-xs text-destructive">Ne partagez jamais ces informations.</p>
              </div>
              <SecretField label="Phrase de récupération (24 mots)" value={secrets.mnemonic} />
              <SecretField label="Clé privée (hex)" value={secrets.private_key} />
              <Button variant="outline" onClick={() => { setShowSecrets(false); setSecrets(null); }} className="w-full">
                <EyeOff size={16} className="mr-2" /> Masquer les secrets
              </Button>
            </div>
          ) : (
            <Button variant="outline" onClick={handleReveal} disabled={revealing} className="w-full">
              {revealing ? <Loader2 className="animate-spin mr-2" size={16} /> : <Eye size={16} className="mr-2" />}
              Afficher la seed & clé privée
            </Button>
          )}

          {/* Addresses */}
          <div className="space-y-3">
            {!showAddresses ? (
              <Button variant="outline" onClick={handleListAddresses} disabled={loadingAddresses} className="w-full">
                {loadingAddresses ? <Loader2 className="animate-spin mr-2" size={16} /> : <List size={16} className="mr-2" />}
                Lister les adresses dérivées
              </Button>
            ) : (
              <div className="rounded-xl bg-card card-neon-border overflow-hidden">
                <div className="p-3 flex items-center justify-between border-b border-border">
                  <span className="text-sm font-semibold text-foreground">Adresses ({addresses.filter(a => a.type === addressFilter).length})</span>
                  <div className="flex gap-1">
                    <Button size="sm" variant={addressFilter === "receiving" ? "default" : "ghost"} onClick={() => setAddressFilter("receiving")} className="text-xs h-7 px-2">Réception</Button>
                    <Button size="sm" variant={addressFilter === "change" ? "default" : "ghost"} onClick={() => setAddressFilter("change")} className="text-xs h-7 px-2">Change</Button>
                  </div>
                </div>
                <div className="max-h-80 overflow-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead className="text-xs w-10">#</TableHead><TableHead className="text-xs">Adresse</TableHead><TableHead className="text-xs w-40">Chemin</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {addresses.filter(a => a.type === addressFilter).map(a => (
                        <TableRow key={a.path}>
                          <TableCell className="text-xs font-mono text-muted-foreground">{a.index}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <span className="text-xs font-mono text-foreground break-all">{a.address}</span>
                              <button onClick={() => copyToClipboard(a.address, `Adresse ${a.index}`)} className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                                {copied === `Adresse ${a.index}` ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
                              </button>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs font-mono text-muted-foreground">{a.path}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="p-2 border-t border-border">
                  <Button variant="ghost" size="sm" onClick={() => setShowAddresses(false)} className="w-full text-xs">Masquer</Button>
                </div>
              </div>
            )}
          </div>

          {/* Transactions */}
          <div className="space-y-3">
            {!showTransactions ? (
              <Button variant="outline" onClick={handleListTransactions} disabled={loadingTxs} className="w-full">
                {loadingTxs ? <Loader2 className="animate-spin mr-2" size={16} /> : <RefreshCw size={16} className="mr-2" />}
                Voir les transactions blockchain
              </Button>
            ) : (
              <div className="rounded-xl bg-card card-neon-border overflow-hidden">
                <div className="p-3 flex items-center justify-between border-b border-border">
                  <span className="text-sm font-semibold text-foreground">Transactions ({transactions.length})</span>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={handleListTransactions} disabled={loadingTxs} className="text-xs h-7 px-2">
                      {loadingTxs ? <Loader2 className="animate-spin" size={12} /> : <RefreshCw size={12} />}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowTransactions(false)} className="text-xs h-7 px-2">Masquer</Button>
                  </div>
                </div>
                {transactions.length === 0 ? (
                  <div className="p-6 text-center">
                    <p className="text-sm text-muted-foreground">Aucune transaction trouvée</p>
                  </div>
                ) : (
                  <div className="max-h-96 overflow-auto divide-y divide-border">
                    {transactions.map((tx) => (
                      <div key={tx.txid} className="p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {tx.type === "incoming" ? (
                              <div className="w-7 h-7 rounded-full bg-green-500/20 flex items-center justify-center"><ArrowDownLeft size={14} className="text-green-400" /></div>
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-red-500/20 flex items-center justify-center"><ArrowUpRight size={14} className="text-red-400" /></div>
                            )}
                            <div>
                              <p className="text-xs font-semibold text-foreground">{tx.type === "incoming" ? "Reçu" : "Envoyé"}</p>
                              <p className="text-[10px] text-muted-foreground">{formatDate(tx.block_time)}</p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className={`text-sm font-mono font-bold ${tx.type === "incoming" ? "text-green-400" : "text-red-400"}`}>
                              {tx.type === "incoming" ? "+" : "-"}{tx.value_ltc} LTC
                            </p>
                            <p className="text-[10px] text-muted-foreground">{tx.value_sat.toLocaleString()} litoshis</p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          {getConfirmationBadge(tx.confirmations, tx.confirmed)}
                          <div className="flex items-center gap-2">
                            {tx.fee > 0 && <span className="text-[10px] text-muted-foreground">Frais: {tx.fee.toLocaleString()} lit</span>}
                            <a href={`https://litecoinspace.org/tx/${tx.txid}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80 transition-colors">
                              <ExternalLink size={12} />
                            </a>
                            <button onClick={() => copyToClipboard(tx.txid, `TX ${tx.txid.slice(0, 8)}`)} className="text-muted-foreground hover:text-primary transition-colors">
                              {copied === `TX ${tx.txid.slice(0, 8)}` ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
                            </button>
                          </div>
                        </div>
                        <p className="text-[10px] font-mono text-muted-foreground/60 break-all">{tx.txid}</p>
                      </div>
                    ))}
                  </div>
                )}
                {tipHeight > 0 && (
                  <div className="p-2 border-t border-border text-center">
                    <span className="text-[10px] text-muted-foreground">Hauteur blockchain : {tipHeight.toLocaleString()}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Delete */}
          {confirmDelete ? (
            <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/30 space-y-3">
              <p className="text-sm text-destructive font-semibold">⚠️ Êtes-vous sûr ?</p>
              <p className="text-xs text-destructive/80">Action irréversible. Sauvegardez votre phrase de récupération.</p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={handleDelete} disabled={deleting} className="flex-1">
                  {deleting ? <Loader2 className="animate-spin mr-2" size={16} /> : <Trash2 size={16} className="mr-2" />} Confirmer
                </Button>
                <Button variant="outline" onClick={() => setConfirmDelete(false)} className="flex-1">Annuler</Button>
              </div>
            </div>
          ) : (
            <Button variant="destructive" onClick={() => setConfirmDelete(true)} className="w-full">
              <Trash2 size={16} className="mr-2" /> Supprimer le wallet
            </Button>
          )}

          {/* Site Invoices */}
          <div className="rounded-xl bg-card card-neon-border p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-foreground flex items-center gap-2">
                <Users size={16} className="text-primary" /> Recharges utilisateurs (LTC)
              </h4>
              <Button variant="outline" size="sm" onClick={handleListSiteInvoices} disabled={loadingSiteInvoices}>
                {loadingSiteInvoices ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                <span className="ml-1">{showSiteInvoices ? "Rafraîchir" : "Charger"}</span>
              </Button>
            </div>
            {showSiteInvoices && (
              siteInvoices.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">Aucune recharge LTC enregistrée</p>
              ) : (
                <div className="overflow-x-auto -mx-4 px-4">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Utilisateur</TableHead>
                        <TableHead className="text-xs">Montant</TableHead>
                        <TableHead className="text-xs">LTC</TableHead>
                        <TableHead className="text-xs">Statut</TableHead>
                        <TableHead className="text-xs">Date</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {siteInvoices.map((inv: any) => (
                        <TableRow key={inv.id}>
                          <TableCell className="text-xs">
                            <div>
                              <span className="font-medium text-foreground">{inv.username}</span><br />
                              <span className="text-muted-foreground text-[10px]">{inv.user_grade}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs font-mono font-bold">{parseFloat(inv.amount_eur).toFixed(2)}€</TableCell>
                          <TableCell className="text-xs font-mono text-primary">{inv.ltc_amount}</TableCell>
                          <TableCell>
                            {inv.status === "confirmed" && <Badge variant="outline" className="text-green-400 border-green-400/30 bg-green-400/10 text-[10px]">Confirmé ✓</Badge>}
                            {inv.status === "pending" && <Badge variant="outline" className="text-yellow-400 border-yellow-400/30 bg-yellow-400/10 text-[10px]">En attente</Badge>}
                            {inv.status === "detected" && <Badge variant="outline" className="text-blue-400 border-blue-400/30 bg-blue-400/10 text-[10px]">Détecté</Badge>}
                            {inv.status === "expired" && <Badge variant="outline" className="text-muted-foreground border-muted/30 text-[10px]">Expiré</Badge>}
                            {inv.status === "cancelled" && <Badge variant="outline" className="text-destructive border-destructive/30 text-[10px]">Annulé</Badge>}
                          </TableCell>
                          <TableCell className="text-[10px] text-muted-foreground whitespace-nowrap">
                            {new Date(inv.created_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <p className="text-xs text-muted-foreground text-center mt-2">
                    {siteInvoices.filter((i: any) => i.status === "confirmed").length} confirmée(s) sur {siteInvoices.length} total
                  </p>
                </div>
              )
            )}
          </div>

          {/* Tutorial */}
          <TutorialSection showTutorial={showTutorial} setShowTutorial={setShowTutorial} />
        </div>
      )}
    </AdminFixedPage>
  );
};

const TutorialSection = ({ showTutorial, setShowTutorial }: { showTutorial: boolean; setShowTutorial: (v: boolean) => void }) => (
  <div className="rounded-xl bg-card card-neon-border overflow-hidden">
    <button onClick={() => setShowTutorial(!showTutorial)} className="w-full p-4 flex items-center justify-between text-left">
      <div className="flex items-center gap-3">
        <BookOpen size={18} className="text-primary" />
        <span className="text-sm font-semibold text-foreground">Tutoriel : connecter votre wallet LTC</span>
      </div>
      {showTutorial ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
    </button>
    {showTutorial && (
      <div className="px-4 pb-4 space-y-4 text-xs text-muted-foreground leading-relaxed">
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-foreground">📱 1. Electrum-LTC (Desktop & Mobile)</h4>
          <p>Electrum-LTC est le fork officiel d'Electrum pour Litecoin.</p>
          <ol className="list-decimal ml-4 space-y-1">
            <li>Téléchargez <span className="text-primary font-medium">Electrum-LTC</span> depuis <span className="font-mono text-primary">electrum-ltc.org</span></li>
            <li>Cliquez sur <strong>"Restaurer un portefeuille"</strong></li>
            <li>Choisissez <strong>"J'ai déjà une graine"</strong></li>
            <li>Collez votre <strong>phrase de récupération (24 mots)</strong></li>
            <li>Cochez <strong>"BIP39 seed"</strong> dans les options</li>
            <li>Chemin de dérivation : <span className="font-mono bg-background/50 px-1 rounded-sm">m/84'/2'/0'</span> (Native SegWit)</li>
          </ol>
        </div>

        <div className="border-t border-border pt-4 space-y-2">
          <h4 className="text-sm font-semibold text-foreground">🦊 2. Litewallet (Mobile)</h4>
          <p>Application officielle Litecoin Foundation.</p>
          <ol className="list-decimal ml-4 space-y-1">
            <li>Installez <span className="text-primary font-medium">Litewallet</span> (iOS/Android)</li>
            <li>Importez via les <strong>24 mots</strong></li>
            <li>Le wallet se synchronise automatiquement</li>
          </ol>
        </div>

        <div className="border-t border-border pt-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
          <p className="text-xs text-destructive font-semibold">🔒 Règles de sécurité :</p>
          <ul className="list-disc ml-4 mt-2 space-y-1 text-destructive/80">
            <li>Ne partagez <strong>JAMAIS</strong> votre phrase de récupération</li>
            <li>Sauvegardez hors ligne</li>
            <li>Chemin de dérivation : <span className="font-mono">m/84'/2'/0'/0/0</span> (BIP84 SegWit natif LTC)</li>
          </ul>
        </div>
      </div>
    )}
  </div>
);

export default AdminLtcWallet;
