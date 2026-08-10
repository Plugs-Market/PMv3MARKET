import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Wallet, ArrowLeft, Eye, EyeOff, Trash2, Loader2, Copy, Check, BookOpen, ChevronDown, ChevronUp, AlertTriangle, Plus, List, ArrowDownLeft, ArrowUpRight, RefreshCw, ExternalLink, Users, Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { ethWalletInvoke } from "@/lib/wallet/wallet-admin-client";

interface WalletInfo { address: string; public_key: string; has_seed: boolean; created_at: string; }
interface WalletSecrets { mnemonic: string; private_key: string; public_key: string; address: string; }

const AdminEthWallet = ({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) => {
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
  const [transactions, setTransactions] = useState<any[]>([]);
  const [showTransactions, setShowTransactions] = useState(false);
  const [loadingTxs, setLoadingTxs] = useState(false);
  const [siteInvoices, setSiteInvoices] = useState<any[]>([]);
  const [showSiteInvoices, setShowSiteInvoices] = useState(false);
  const [loadingSiteInvoices, setLoadingSiteInvoices] = useState(false);
  const [balance, setBalance] = useState<{ total_wei: string; total_eth: string; eth_eur_rate: number; total_eur: number | null; scanned_addresses: number } | null>(null);
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawDest, setWithdrawDest] = useState("");
  const [estimating, setEstimating] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [estimate, setEstimate] = useState<any>(null);
  const [withdrawResult, setWithdrawResult] = useState<any>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawPassword, setWithdrawPassword] = useState("");
  const getToken = () => localStorage.getItem("plugs_market_token");

  const invoke = (action: string, extra: Record<string, unknown> = {}) =>
    ethWalletInvoke({ body: { action, session_token: getToken(), ...extra } });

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

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const { data } = await invoke("generate_wallet");
      if (!data?.success) toast.error(data?.error || "Erreur");
      else { setNewWalletSecrets(data.wallet); toast.success("Wallet Ethereum créé !"); await fetchWallet(); }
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
      if (data?.success) { setTransactions(data.transactions || []); setShowTransactions(true); }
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

  const handleEstimateWithdraw = async () => {
    if (!/^0x[a-fA-F0-9]{40}$/.test(withdrawDest.trim())) {
      toast.error("Adresse Ethereum invalide");
      return;
    }
    setEstimating(true);
    setEstimate(null);
    setWithdrawResult(null);
    try {
      const { data } = await invoke("estimate_withdraw", { destination: withdrawDest.trim() });
      if (data?.success) {
        setEstimate(data.estimate);
        if (data.estimate.tx_count === 0) toast.warning("Aucune adresse avec un solde suffisant");
      } else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur"); }
    finally { setEstimating(false); }
  };

  const handleConfirmWithdraw = async () => {
    if (!withdrawPassword) { toast.error("Mot de passe requis"); return; }
    setWithdrawing(true);
    try {
      const { data, error } = await invoke("withdraw", { destination: withdrawDest.trim(), password: withdrawPassword });
      if (data?.success) {
        setWithdrawResult(data.withdraw);
        toast.success(`Retrait envoyé : ${data.withdraw.success_count}/${data.withdraw.tx_count} transactions`);
        setConfirmWithdraw(false);
        setEstimate(null);
        setWithdrawPassword("");
        await fetchBalance();
      } else {
        toast.error(data?.error || error?.message || "Erreur lors du retrait");
      }
    } catch (e: any) { toast.error(e?.message || "Erreur lors du retrait"); }
    finally { setWithdrawing(false); }
  };

  const formatDate = (ts: number | null) => {
    if (!ts) return "En attente...";
    return new Date(ts * 1000).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  const getConfirmationBadge = (confirmations: number, confirmed: boolean) => {
    if (!confirmed) return <Badge variant="outline" className="text-yellow-400 border-yellow-400/30 bg-yellow-400/10 text-[10px]">Non confirmé</Badge>;
    if (confirmations < 6) return <Badge variant="outline" className="text-orange-400 border-orange-400/30 bg-orange-400/10 text-[10px]">{confirmations} conf.</Badge>;
    if (confirmations < 12) return <Badge variant="outline" className="text-blue-400 border-blue-400/30 bg-blue-400/10 text-[10px]">{confirmations} conf.</Badge>;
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
          <h2 className="font-display text-xl font-bold neon-text">Ethereum Wallet</h2>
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
              <SecretField label="Adresse Ethereum" value={newWalletSecrets.address} />
              <Button onClick={() => setNewWalletSecrets(null)} className="w-full">J'ai sauvegardé mes clés</Button>
            </div>
          ) : (
            <div className="text-center py-8 space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-primary/20 flex items-center justify-center mx-auto">
                <Wallet size={32} className="text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Aucun wallet ETH configuré</p>
                <p className="text-xs text-muted-foreground mt-1">Créez un portefeuille Ethereum HD (BIP44) pour recevoir des paiements.</p>
              </div>
              <Button onClick={handleGenerate} disabled={generating} className="w-full">
                {generating ? <Loader2 className="animate-spin mr-2" size={16} /> : <Plus size={16} className="mr-2" />}
                Créer un nouveau wallet ETH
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
              <span className="text-sm font-semibold text-green-400">Wallet ETH actif</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground uppercase tracking-wide">Adresse Ethereum</span>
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
                  <span className="text-2xl font-bold text-primary font-mono">{balance.total_eth}</span>
                  <span className="text-sm text-muted-foreground">ETH</span>
                </div>
                {balance.total_eur !== null && (
                  <div className="flex items-baseline gap-2">
                    <span className="text-lg font-semibold text-foreground">{balance.total_eur.toLocaleString("fr-FR", { minimumFractionDigits: 2 })} €</span>
                  </div>
                )}
                {balance.eth_eur_rate > 0 && (
                  <div className="text-[10px] text-muted-foreground">
                    1 ETH = {balance.eth_eur_rate.toLocaleString("fr-FR")} € • {balance.scanned_addresses} adresses scannées
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Impossible de charger le solde</p>
            )}
          </div>

          {/* Withdraw / Sweep */}
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Send size={16} className="text-primary" /> Retirer vers un wallet externe
              </span>
              {showWithdraw && (
                <Button variant="ghost" size="sm" onClick={() => { setShowWithdraw(false); setEstimate(null); setWithdrawResult(null); setConfirmWithdraw(false); }} className="h-7 px-2 text-xs">Fermer</Button>
              )}
            </div>
            {!showWithdraw ? (
              <Button onClick={() => setShowWithdraw(true)} className="w-full" variant="outline">
                <Send size={16} className="mr-2" /> Retirer mes ETH
              </Button>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">Adresse de destination (0x...)</label>
                  <Input
                    placeholder="0x..."
                    value={withdrawDest}
                    onChange={(e) => { setWithdrawDest(e.target.value); setEstimate(null); setConfirmWithdraw(false); }}
                    className="mt-1 font-mono text-xs"
                    disabled={withdrawing}
                  />
                  {wallet?.address ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2 w-full"
                      disabled={withdrawing}
                      onClick={() => { setWithdrawDest(wallet.address); setEstimate(null); setConfirmWithdraw(false); }}
                    >
                      Consolider vers l'adresse principale
                    </Button>
                  ) : null}
                </div>


                {!estimate ? (
                  <Button onClick={handleEstimateWithdraw} disabled={estimating || !withdrawDest.trim()} className="w-full">
                    {estimating ? <Loader2 className="animate-spin mr-2" size={16} /> : <RefreshCw size={16} className="mr-2" />}
                    Calculer l'estimation
                  </Button>
                ) : (
                  <div className="space-y-3">
                    <div className="p-3 rounded-lg bg-background/50 border border-border space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Adresses à balayer</span>
                        <span className="font-mono text-foreground">{estimate.tx_count}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Gas price</span>
                        <span className="font-mono text-foreground">{estimate.gas_price_gwei.toFixed(2)} Gwei</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Frais par tx</span>
                        <span className="font-mono text-foreground">{estimate.gas_cost_eth_per_tx.toFixed(8)} ETH</span>
                      </div>
                      <div className="flex justify-between text-sm pt-2 border-t border-border">
                        <span className="font-semibold text-foreground">Total à recevoir</span>
                        <span className="font-mono font-bold text-primary">{estimate.total_sendable_eth} ETH</span>
                      </div>
                    </div>

                    {estimate.tx_count > 0 && (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Détails des adresses ({estimate.sources.length})</summary>
                        <div className="mt-2 space-y-1 max-h-40 overflow-auto">
                          {estimate.sources.map((s: any) => (
                            <div key={s.index} className="flex justify-between text-[10px] font-mono p-1.5 rounded-sm bg-background/50">
                              <span className="text-muted-foreground">#{s.index}</span>
                              <span className="text-foreground truncate mx-2">{s.address.slice(0, 10)}...{s.address.slice(-6)}</span>
                              <span className="text-primary">{s.sendable_eth}</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    {estimate.tx_count > 0 && !confirmWithdraw && (
                      <Button onClick={() => setConfirmWithdraw(true)} className="w-full" variant="default">
                        <Send size={16} className="mr-2" /> Procéder au retrait
                      </Button>
                    )}

                    {confirmWithdraw && (
                      <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 space-y-3">
                        <div className="flex gap-2">
                          <AlertTriangle size={16} className="text-destructive shrink-0 mt-0.5" />
                          <p className="text-xs text-destructive">
                            Action irréversible. {estimate.total_sendable_eth} ETH seront envoyés vers <span className="font-mono">{withdrawDest.slice(0, 10)}...{withdrawDest.slice(-6)}</span> en {estimate.tx_count} transaction(s).
                          </p>
                        </div>
                        <div>
                          <label className="text-xs text-destructive uppercase tracking-wide">Confirmez avec votre mot de passe admin</label>
                          <Input
                            type="password"
                            placeholder="Mot de passe"
                            value={withdrawPassword}
                            onChange={(e) => setWithdrawPassword(e.target.value)}
                            className="mt-1"
                            disabled={withdrawing}
                            autoComplete="current-password"
                          />
                        </div>
                        <div className="flex gap-2">
                          <Button onClick={handleConfirmWithdraw} disabled={withdrawing || !withdrawPassword} variant="destructive" className="flex-1">
                            {withdrawing ? <Loader2 className="animate-spin mr-2" size={16} /> : <Send size={16} className="mr-2" />}
                            Confirmer
                          </Button>
                          <Button onClick={() => { setConfirmWithdraw(false); setWithdrawPassword(""); }} disabled={withdrawing} variant="outline" className="flex-1">Annuler</Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {withdrawResult && (
                  <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/30 space-y-2">
                    <p className="text-xs font-semibold text-green-400">
                      ✅ {withdrawResult.success_count}/{withdrawResult.tx_count} transactions envoyées ({withdrawResult.total_sent_eth} ETH)
                    </p>
                    <div className="space-y-1 max-h-40 overflow-auto">
                      {withdrawResult.results.map((r: any, idx: number) => (
                        <div key={idx} className="text-[10px] font-mono flex items-center justify-between">
                          <span className="text-muted-foreground">#{r.index}</span>
                          {r.txid ? (
                            <a href={`https://etherscan.io/tx/${r.txid}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline flex items-center gap-1 truncate">
                              {r.txid.slice(0, 12)}...<ExternalLink size={10} />
                            </a>
                          ) : (
                            <span className="text-destructive truncate">{r.error}</span>
                          )}
                        </div>
                      ))}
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
                  <span className="text-sm font-semibold text-foreground">Adresses ({addresses.length})</span>
                </div>
                <div className="max-h-80 overflow-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead className="text-xs w-10">#</TableHead><TableHead className="text-xs">Adresse</TableHead><TableHead className="text-xs w-40">Chemin</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {addresses.map(a => (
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
                              {tx.type === "incoming" ? "+" : "-"}{tx.value_eth} ETH
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          {getConfirmationBadge(tx.confirmations, tx.confirmed)}
                          <div className="flex items-center gap-2">
                            {tx.fee > 0 && <span className="text-[10px] text-muted-foreground">Gas: {tx.fee.toFixed(6)} ETH</span>}
                            <a href={`https://etherscan.io/tx/${tx.txid}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80 transition-colors">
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
                <Users size={16} className="text-primary" /> Recharges utilisateurs (ETH)
              </h4>
              <Button variant="outline" size="sm" onClick={handleListSiteInvoices} disabled={loadingSiteInvoices}>
                {loadingSiteInvoices ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                <span className="ml-1">{showSiteInvoices ? "Rafraîchir" : "Charger"}</span>
              </Button>
            </div>
            {showSiteInvoices && (
              siteInvoices.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">Aucune recharge ETH enregistrée</p>
              ) : (
                <div className="overflow-x-auto -mx-4 px-4">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Utilisateur</TableHead>
                        <TableHead className="text-xs">Montant</TableHead>
                        <TableHead className="text-xs">ETH</TableHead>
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
                          <TableCell className="text-xs font-mono text-primary">{inv.eth_amount}</TableCell>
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
        <span className="text-sm font-semibold text-foreground">Tutoriel : connecter votre wallet ETH</span>
      </div>
      {showTutorial ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
    </button>
    {showTutorial && (
      <div className="px-4 pb-4 space-y-4 text-xs text-muted-foreground leading-relaxed">
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-foreground">🦊 1. MetaMask (Extension navigateur & Mobile)</h4>
          <ol className="list-decimal ml-4 space-y-1">
            <li>Installez <span className="text-primary font-medium">MetaMask</span> depuis <span className="font-mono text-primary">metamask.io</span></li>
            <li>Cliquez sur <strong>"Importer un portefeuille"</strong></li>
            <li>Collez votre <strong>phrase de récupération (24 mots)</strong></li>
            <li>MetaMask dérivera automatiquement vos adresses avec le chemin <span className="font-mono bg-background/50 px-1 rounded-sm">m/44'/60'/0'/0/x</span></li>
          </ol>
        </div>

        <div className="border-t border-border pt-4 space-y-2">
          <h4 className="text-sm font-semibold text-foreground">💎 2. Trust Wallet (Mobile)</h4>
          <ol className="list-decimal ml-4 space-y-1">
            <li>Installez <span className="text-primary font-medium">Trust Wallet</span> (iOS/Android)</li>
            <li>Choisissez <strong>"J'ai déjà un portefeuille"</strong></li>
            <li>Importez via les <strong>24 mots</strong></li>
            <li>Le wallet se synchronise automatiquement</li>
          </ol>
        </div>

        <div className="border-t border-border pt-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
          <p className="text-xs text-destructive font-semibold">🔒 Règles de sécurité :</p>
          <ul className="list-disc ml-4 mt-2 space-y-1 text-destructive/80">
            <li>Ne partagez <strong>JAMAIS</strong> votre phrase de récupération</li>
            <li>Sauvegardez hors ligne</li>
            <li>Chemin de dérivation : <span className="font-mono">m/44'/60'/0'/0/0</span> (BIP44 Ethereum)</li>
          </ul>
        </div>
      </div>
    )}
  </div>
);

export default AdminEthWallet;
