import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Trash2, UserCog, RefreshCw, Users, Search, Wallet, Check, X } from "lucide-react";
import { toast } from "sonner";

interface AdminUser {
  id: string;
  username: string;
  grade: string;
  telegram_id: number | null;
  created_at: string;
  balance_eur: number;
}

const GRADES = ["membre", "Demo Admin", "Admin"];

const AdminUsersList = ({ isReadOnly = false }: { isReadOnly?: boolean }) => {
  const { user } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingUser, setEditingUser] = useState<string | null>(null);
  const [editingBalance, setEditingBalance] = useState<string | null>(null);
  const [balanceValue, setBalanceValue] = useState("");
  const [search, setSearch] = useState("");

  const fetchUsers = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "list_users", session_token: token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors du chargement");
        return;
      }
      setUsers(data.users);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const updateGrade = async (targetId: string, newGrade: string) => {
    if (!user) return;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "update_grade", session_token: token, target_user_id: targetId, new_grade: newGrade },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      toast.success("Grade mis à jour");
      setEditingUser(null);
      fetchUsers();
    } catch {
      toast.error("Erreur de connexion");
    }
  };

  const updateBalance = async (targetId: string) => {
    if (!user) return;
    const numVal = parseFloat(balanceValue);
    if (isNaN(numVal) || numVal < 0) {
      toast.error("Montant invalide");
      return;
    }
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "update_balance", session_token: token, target_user_id: targetId, new_balance: numVal },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      toast.success("Solde mis à jour");
      setEditingBalance(null);
      fetchUsers();
    } catch {
      toast.error("Erreur de connexion");
    }
  };

  const deleteUser = async (targetId: string, username: string) => {
    if (!user) return;
    if (!confirm(`Supprimer le compte "${username}" ? Cette action est irréversible.`)) return;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-users", {
        body: { action: "delete_user", session_token: token, target_user_id: targetId },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        return;
      }
      toast.success("Utilisateur supprimé");
      fetchUsers();
    } catch {
      toast.error("Erreur de connexion");
    }
  };

  const filtered = users.filter((u) =>
    u.username.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Users className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Utilisateurs</h2>
        <Button variant="ghost" size="icon" onClick={fetchUsers} className="ml-auto shrink-0">
          <RefreshCw size={18} />
        </Button>
      </div>

      <div className="mb-4 relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          placeholder="Rechercher un utilisateur..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary"
        />
      </div>

      <div className="mb-4 p-3 rounded-xl bg-primary/10 border border-primary/20">
        <p className="text-sm text-primary font-medium">
          {filtered.length} utilisateur{filtered.length > 1 ? "s" : ""}
          {search && ` trouvé${filtered.length > 1 ? "s" : ""}`}
        </p>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : (
        <div className="space-y-3">
          {filtered.map((u) => (
            <div key={u.id} className="p-4 rounded-xl bg-card card-neon-border">
              <div className="flex items-center justify-between mb-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground truncate">{u.username}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(u.created_at).toLocaleDateString("fr-FR")}
                    {u.telegram_id ? ` • TG: ${u.telegram_id}` : ""}
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-primary/20 text-primary text-xs font-bold uppercase tracking-wide shrink-0 ml-2">
                  {u.grade}
                </span>
              </div>

              {/* Solde EUR */}
              <div className="flex items-center gap-2 mb-2 py-2 px-3 rounded-lg bg-secondary/50">
                <Wallet size={14} className="text-primary shrink-0" />
                {editingBalance === u.id ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={balanceValue}
                      onChange={(e) => setBalanceValue(e.target.value)}
                      className="flex-1 px-2 py-1 rounded bg-background border border-border text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-primary [font-size:16px_!important]"
                      autoFocus
                    />
                    <span className="text-xs text-muted-foreground">€</span>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-primary" onClick={() => updateBalance(u.id)}>
                      <Check size={14} />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => setEditingBalance(null)}>
                      <X size={14} />
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-sm font-medium text-foreground">{Number(u.balance_eur).toFixed(2)} €</span>
                    {!isReadOnly && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs text-primary ml-auto"
                        onClick={() => {
                          setEditingBalance(u.id);
                          setBalanceValue(String(u.balance_eur));
                          setEditingUser(null);
                        }}
                      >
                        Modifier
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {!isReadOnly && editingUser === u.id ? (
                <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-border">
                  {GRADES.map((g) => (
                    <Button
                      key={g}
                      size="sm"
                      variant={u.grade === g ? "default" : "outline"}
                      className="text-xs"
                      onClick={() => updateGrade(u.id, g)}
                    >
                      {g}
                    </Button>
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs text-muted-foreground"
                    onClick={() => setEditingUser(null)}
                  >
                    Annuler
                  </Button>
                </div>
              ) : !isReadOnly ? (
                <div className="flex gap-2 mt-3 pt-3 border-t border-border">
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs gap-1.5 flex-1"
                    onClick={() => {
                      setEditingUser(u.id);
                      setEditingBalance(null);
                    }}
                  >
                    <UserCog size={14} />
                    Modifier grade
                  </Button>
                  {u.id !== user?.id && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs gap-1.5 text-destructive hover:bg-destructive/10 border-destructive/30"
                      onClick={() => deleteUser(u.id, u.username)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  )}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminUsersList;
