import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Loader2, Search, UserPlus, X, Users } from "lucide-react";
import { toast } from "sonner";
import { invokeSupportTickets, uploadTicketImage as uploadTicketImageApi } from "@/lib/tickets/support-tickets-client";

interface Participant {
  id: string | null;
  user_id: string;
  username: string;
  avatar_url?: string | null;
  role: "buyer" | "admin" | "support" | string;
  removable: boolean;
}

interface FoundUser {
  id: string;
  username: string;
  grade: string;
}

const ROLE_BADGE: Record<string, { label: string; className: string }> = {
  buyer: { label: "Acheteur", className: "bg-primary/15 text-primary border border-primary/30" },
  admin: { label: "Admin", className: "bg-accent/15 text-accent border border-accent/30" },
  support: { label: "Support", className: "bg-green-500/15 text-green-400 border border-green-500/30" },
};

interface Props {
  ticketId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

const AdminTicketParticipants = ({ ticketId, open, onOpenChange }: Props) => {
  const token = localStorage.getItem("plugs_market_token");
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FoundUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await invokeSupportTickets({
        body: { action: "list_participants", session_token: token, ticket_id: ticketId },
      });
      if (data?.success) setParticipants(data.participants || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ticketId]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const { data } = await invokeSupportTickets({
          body: { action: "search_ticket_users", session_token: token, query: q },
        });
        setResults(data?.success ? data.users || [] : []);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  const addUser = async (u: FoundUser) => {
    setBusyId(u.id);
    try {
      const { data } = await invokeSupportTickets({
        body: { action: "add_participant", session_token: token, ticket_id: ticketId, user_id: u.id },
      });
      if (!data?.success) {
        toast.error(data?.error || "Ajout impossible");
        return;
      }
      toast.success(`${u.username} ajouté au ticket`);
      setQuery("");
      setResults([]);
      load();
    } finally {
      setBusyId(null);
    }
  };

  const removeUser = async (p: Participant) => {
    setBusyId(p.user_id);
    try {
      const { data } = await invokeSupportTickets({
        body: { action: "remove_participant", session_token: token, ticket_id: ticketId, user_id: p.user_id },
      });
      if (!data?.success) {
        toast.error(data?.error || "Suppression impossible");
        return;
      }
      toast.success(`${p.username} retiré du ticket`);
      load();
    } finally {
      setBusyId(null);
    }
  };

  const existingIds = new Set(participants.map((p) => p.user_id));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Users size={16} className="text-primary" /> Participants du ticket
          </DialogTitle>
          <DialogDescription className="text-xs">
            Ajoutez des utilisateurs inscrits sur le site : ils verront la commande et le ticket depuis « Mes commandes ».
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un nom d'utilisateur…"
              className="pl-9 h-9 text-sm"
            />
            {searching && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-primary" />}
          </div>

          {results.length > 0 && (
            <div className="rounded-xl border border-border divide-y divide-border/60 max-h-48 overflow-y-auto">
              {results.map((u) => {
                const already = existingIds.has(u.id);
                return (
                  <button
                    key={u.id}
                    disabled={already || busyId === u.id}
                    onClick={() => addUser(u)}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-secondary/50 disabled:opacity-50"
                  >
                    <span className="text-sm text-foreground flex-1 truncate">{u.username}</span>
                    {already ? (
                      <span className="text-[10px] text-muted-foreground">Déjà présent</span>
                    ) : busyId === u.id ? (
                      <Loader2 size={14} className="animate-spin text-primary" />
                    ) : (
                      <UserPlus size={14} className="text-primary" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Accès au ticket ({participants.length})
            </p>
            {loading ? (
              <div className="flex justify-center py-6"><Loader2 className="animate-spin text-primary" size={18} /></div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {participants.map((p) => {
                  const badge = ROLE_BADGE[p.role] || ROLE_BADGE.support;
                  return (
                    <div key={p.user_id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-secondary/40 border border-border/60">
                      <span className="text-sm text-foreground flex-1 truncate">{p.username}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${badge.className}`}>
                        {badge.label}
                      </span>
                      {p.removable && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          disabled={busyId === p.user_id}
                          onClick={() => removeUser(p)}
                        >
                          {busyId === p.user_id ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default AdminTicketParticipants;
