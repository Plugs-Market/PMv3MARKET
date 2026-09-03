import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Wallet, ArrowLeft, Eye, EyeOff, Trash2, Loader2, Copy, Check, BookOpen, ChevronDown, ChevronUp, AlertTriangle, Plus, ArrowDownLeft, ArrowUpRight, RefreshCw, ExternalLink, Users, Send } from "lucide-react";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { tonWalletInvoke } from "@/lib/wallet/wallet-admin-client";

interface WalletInfo { address: string; public_key: string; has_seed: boolean; created_at: string; }
interface WalletSecrets { mnemonic: string; private_key: string | null; public_key: string; address: string; }

const AdminTonWallet = ({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) => {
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
  const [transactions, setTransactions] = useState<any[]>([]);
  const [showTransactions, setShowTransactions] = useState(false);
  const [loadingTxs, setLoadingTxs] = useState(false);
  const [siteInvoices, setSiteInvoices] = useState<any[]>([]);
  const [showSiteInvoices, setShowSiteInvoices] = useState(false);
  const [loadingSiteInvoices, setLoadingSiteInvoices] = useState(false);
  const [balance, setBalance] = useState<{ total_nano: string; total_ton: string; ton_eur_rate: number; total_eur: number | null } | null>(null);
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawAddr, setWithdrawAddr] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [sendAll, setSendAll] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const getToken = () => localStorage.getItem("plugs_market_token");

  const invoke = (action: string, extra: Record<string, unknown> = {}) =>
    tonWalletInvoke({ body: { action, session_token: getToken(), ...extra } });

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
    if (!withdrawAddr.trim()) { toast.error("Adresse TON requise"); return; }
    const amountTon = parseFloat(withdrawAmount);
    if (!sendAll && (!amountTon || amountTon < 0.01)) { toast.error("Montant minimum : 0.01 TON"); return; }
    if (!adminPassword) { toast.error("Mot de passe requis"); return; }
    setWithdrawing(true);
    try {
      const { data } = await invoke("withdraw", { destination: withdrawAddr.trim(), amount_ton: sendAll ? 0 : amountTon, send_all: sendAll, admin_password: adminPassword });
      if (!data?.success) toast.error(data?.error || "Erreur");
      else {
        toast.success("Transaction TON envoyée !");
        setShowWithdraw(false); setConfirmWithdraw(false); setWithdrawAddr(""); setWithdrawAmount(""); setAdminPassword(""); setSendAll(false);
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
      else { setNewWalletSecrets(data.wallet); toast.success("Wallet TON créé !"); await fetchWallet(); }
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

  const formatDate = (ts: number | null) => {
    if (!ts) return "En attente...";
    return new Date(ts * 1000).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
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
          <h2 className="font-display text-xl font-bold neon-text">TON Wallet</h2>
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
                  <p className="text-xs text-yellow-400/80 mt-1">La phrase de récupération ne sera plus affichée automatiquement.</p>
                </div>
              </div>
              <SecretField label="Phrase de récupération (24 mots TON)" value={newWalletSecrets.mnemonic} />
              {newWalletSecrets.private_key && <SecretField label="Clé privée (hex)" value={newWalletSecrets.private_key} />}
              <SecretField label="Clé publique" value={newWalletSecrets.public_key} />
              <SecretField label="Adresse TON (v4R2)" value={newWalletSecrets.address} />
              <Button onClick={() => setNewWalletSecrets(null)} className="w-full">J'ai sauvegardé mes clés</Button>
            </div>
          ) : (
            <div className="text-center py-8 space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-primary/20 flex items-center justify-center mx-auto">
                <Wallet size={32} className="text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Aucun wallet TON configuré</p>
                <p className="text-xs text-muted-foreground mt-1">Créez un portefeuille Toncoin (WalletContract v4R2) pour recevoir les paiements Telegram Wallet.</p>
              </div>
              <Button onClick={handleGenerate} disabled={generating} className="w-full">
                {generating ? <Loader2 className="animate-spin mr-2" size={16} /> : <Plus size={16} className="mr-2" />}
                Créer un nouveau wallet TON
              </Button>
            </div>
          )}
          <TutorialSection showTutorial={showTutorial} setShowTutorial={setShowTutorial} />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              <span className="text-sm font-semibold text-green-400">Wallet TON actif</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground uppercase tracking-wide">Adresse TON</span>
              <div className="flex items-center gap-1 mt-1">
                <p className="text-sm font-mono text-foreground break-all">{wallet.address}</p>
                <CopyButton text={wallet.address} label="Adresse" />
              </div>
            </div>
            <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/20">
              <p className="text-[11px] text-cyan-400">
                Adresse unique : chaque facture est identifiée par un <strong>commentaire (memo)</strong> obligatoire.
              </p>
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
              <div className="flex items-center justify-center py-4"><Loader2 className="animate-spin text-primary" size={20} /></div>
            ) : balance ? (
              <div className="space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-primary font-mono">{parseFloat(balance.total_ton).toFixed(4)}</span>
                  <span className="text-sm text-muted-foreground">TON</span>
                </div>
                {balance.total_eur !== null && (
                  <span className="text-lg font-semibold text-foreground">{balance.total_eur.toLocaleString("fr-FR", { minimumFractionDigits: 2 })} €</span>
                )}
                {balance.ton_eur_rate > 0 && (
                  <div className="text-[10px] text-muted-foreground">1 TON = {balance.ton_eur_rate.toLocaleString("fr-FR")} €</div>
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
                <Send size={16} className="mr-2" /> Retirer des TON
              </Button>
            ) : (
              <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground">🔄 Retrait Toncoin</span>
                  <Button variant="ghost" size="sm" onClick={() => { setShowWithdraw(false); setConfirmWithdraw(false); }} className="h-7 px-2 text-xs">Annuler</Button>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground uppercase tracking-wide mb-1 block">Adresse destination</label>
                    <Input value={withdrawAddr} onChange={e => setWithdrawAddr(e.target.value)} placeholder="UQ... / EQ..." className="font-mono text-xs" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground uppercase tracking-wide mb-1 block">Montant (TON)</label>
                    <Input type="number" step="0.0001" value={withdrawAmount} onChange={e => setWithdrawAmount(e.target.value)} placeholder="1.5" disabled={sendAll} />
                    {withdrawAmount && balance?.ton_eur_rate ? (
                      <p className="text-[10px] text-muted-foreground mt-1">≈ {(parseFloat(withdrawAmount) * balance.ton_eur_rate).toFixed(2)} €</p>
                    ) : null}
                  </div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={sendAll} onChange={e => setSendAll(e.target.checked)} />
                    Envoyer la totalité du solde
                  </label>
                  {balance && (
                    <p className="text-[10px] text-muted-foreground">Solde disponible : {parseFloat(balance.total_ton).toFixed(4)} TON</p>
                  )}
                </div>

                {!confirmWithdraw ? (
                  <Button onClick={() => setConfirmWithdraw(true)} disabled={!withdrawAddr || (!sendAll && !withdrawAmount)} className="w-full">
                    <Send size={16} className="mr-2" /> Vérifier le retrait
                  </Button>
                ) : (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-yellow-500/10 border border-yellow-500/30 flex gap-2">
                      <AlertTriangle size={16} className="text-yellow-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-yellow-400">⚠️ CONFIRMER LE RETRAIT</p>
                        <p className="text-[10px] text-yellow-400/80 mt-1">
                          Envoyer <strong>{sendAll ? "TOUT le solde" : `${withdrawAmount} TON`}</strong> vers <span className="font-mono">{withdrawAddr.slice(0, 10)}...{withdrawAddr.slice(-6)}</span>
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
              <SecretField label="Phrase de récupération (24 mots TON)" value={secrets.mnemonic} />
              {secrets.private_key && <SecretField label="Clé privée (hex)" value={secrets.private_key} />}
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
                  <div className="p-6 text-center"><p className="text-sm text-muted-foreground">Aucune transaction trouvée</p></div>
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
                          <p className={`text-sm font-mono font-bold ${tx.type === "incoming" ? "text-green-400" : "text-red-400"}`}>
                            {tx.type === "incoming" ? "+" : "-"}{tx.value_ton} TON
                          </p>
                        </div>
                        {tx.comment && <p className="text-[10px] text-muted-foreground">Memo : <span className="font-mono text-foreground">{tx.comment}</span></p>}
                        <div className="flex items-center justify-between">
                          <Badge variant="outline" className="text-green-400 border-green-400/30 bg-green-400/10 text-[10px]">Confirmé ✓</Badge>
                          <div className="flex items-center gap-2">
                            <a href={`https://tonviewer.com/transaction/${tx.txid}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80 transition-colors">
                              <ExternalLink size={12} />
                            </a>
                            <button onClick={() => copyToClipboard(tx.txid, `TX ${String(tx.txid).slice(0, 8)}`)} className="text-muted-foreground hover:text-primary transition-colors">
                              {copied === `TX ${String(tx.txid).slice(0, 8)}` ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
                            </button>
                          </div>
                        </div>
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
                <Users size={16} className="text-primary" /> Recharges utilisateurs (TON)
              </h4>
              <Button variant="outline" size="sm" onClick={handleListSiteInvoices} disabled={loadingSiteInvoices}>
                {loadingSiteInvoices ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                <span className="ml-1">{showSiteInvoices ? "Rafraîchir" : "Charger"}</span>
              </Button>
            </div>
            {showSiteInvoices && (
              siteInvoices.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">Aucune recharge TON enregistrée</p>
              ) : (
                <div className="overflow-x-auto -mx-4 px-4">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Utilisateur</TableHead>
                        <TableHead className="text-xs">Montant</TableHead>
                        <TableHead className="text-xs">TON</TableHead>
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
                          <TableCell className="text-xs font-mono text-primary">{inv.ton_amount}</TableCell>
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
        <span className="text-sm font-semibold text-foreground">Tutoriel : connecter votre wallet TON</span>
      </div>
      {showTutorial ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
    </button>
    {showTutorial && (
      <div className="px-4 pb-4 space-y-4 text-xs text-muted-foreground leading-relaxed">
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-foreground">💎 1. Telegram Wallet</h4>
          <ol className="list-decimal ml-4 space-y-1">
            <li>Ouvrez <span className="text-primary font-medium">@wallet</span> dans Telegram</li>
            <li>Choisissez <strong>TON Space</strong> puis « Importer un portefeuille »</li>
            <li>Collez la <strong>phrase de 24 mots</strong> générée ici</li>
          </ol>
        </div>
        <div className="border-t border-border pt-4 space-y-2">
          <h4 className="text-sm font-semibold text-foreground">🔑 2. Tonkeeper (Mobile & Desktop)</h4>
          <ol className="list-decimal ml-4 space-y-1">
            <li>Installez <span className="text-primary font-medium">Tonkeeper</span></li>
            <li>« Importer un portefeuille existant » → 24 mots</li>
            <li>Type de contrat : <span className="font-mono bg-background/50 px-1 rounded-sm">Wallet v4R2</span></li>
          </ol>
        </div>
        <div className="border-t border-border pt-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
          <p className="text-xs text-destructive font-semibold">🔒 Règles de sécurité :</p>
          <ul className="list-disc ml-4 mt-2 space-y-1 text-destructive/80">
            <li>Ne partagez <strong>JAMAIS</strong> votre phrase de récupération</li>
            <li>Le commentaire (memo) est obligatoire pour identifier un paiement</li>
            <li>Une seule adresse de réception est utilisée pour toutes les factures</li>
          </ul>
        </div>
      </div>
    )}
  </div>
);

export default AdminTonWallet;
