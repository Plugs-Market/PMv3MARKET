import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Users, RefreshCw, Copy, Search, Loader2, ArrowDownWideNarrow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type SortKey = "joined_desc" | "joined_asc" | "name_asc";

interface Props {
  guildId: string;
  guildName: string;
  totalMembers?: number | null;
  onBack: () => void;
}

interface Member {
  id: string;
  username: string | null;
  global_name: string | null;
  nick: string | null;
  avatar: string | null;
  is_bot: boolean;
  joined_at: string | null;
  roles?: string[];
}

const PAGE_SIZE = 100;

const AdminDiscordGuildMembers = ({ guildId, guildName, totalMembers, onBack }: Props) => {
  const [members, setMembers] = useState<Member[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [total, setTotal] = useState<number | null>(totalMembers ?? null);
  const [q, setQ] = useState("");
  const [searchResults, setSearchResults] = useState<Member[] | null>(null);
  const [searching, setSearching] = useState(false);
  const sessionToken = localStorage.getItem("plugs_market_token");
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const inflightRef = useRef(false);
  const searchSeqRef = useRef(0);
  const [rolesMap, setRolesMap] = useState<Map<string, { name: string; color: number; position: number }>>(new Map());
  const [sortBy, setSortBy] = useState<SortKey>("joined_desc");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [loadingAll, setLoadingAll] = useState(false);

  const fetchPage = useCallback(async (after: string | null) => {
    const { data, error } = await supabase.functions.invoke("admin-discord", {
      body: {
        action: "list_members_page",
        session_token: sessionToken,
        guild_id: guildId,
        after,
        limit: PAGE_SIZE,
      },
    });
    if (error || data?.error) throw new Error(data?.error || "Erreur de chargement");
    return data as { members: Member[]; next_cursor: string | null; has_more: boolean };
  }, [guildId, sessionToken]);

  const refreshTotal = useCallback(async () => {
    try {
      const { data } = await supabase.functions.invoke("admin-discord", {
        body: { action: "get_guild", session_token: sessionToken, guild_id: guildId },
      });
      if (data?.guild?.approximate_member_count != null) setTotal(data.guild.approximate_member_count);
    } catch { /* noop */ }
  }, [guildId, sessionToken]);

  const reload = useCallback(async () => {
    if (inflightRef.current) return;
    inflightRef.current = true;
    setLoading(true);
    try {
      const res = await fetchPage(null);
      setMembers(res.members);
      setCursor(res.next_cursor);
      setHasMore(res.has_more);
      if (total == null) refreshTotal();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
      inflightRef.current = false;
    }
  }, [fetchPage, refreshTotal, total]);

  const loadMore = useCallback(async () => {
    if (inflightRef.current || !hasMore || !cursor) return;
    inflightRef.current = true;
    setLoadingMore(true);
    try {
      const res = await fetchPage(cursor);
      setMembers((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...res.members.filter((m) => !seen.has(m.id))];
      });
      setCursor(res.next_cursor);
      setHasMore(res.has_more);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingMore(false);
      inflightRef.current = false;
    }
  }, [cursor, fetchPage, hasMore]);

  useEffect(() => {
    setMembers([]);
    setCursor(null);
    setHasMore(true);
    reload();
    // Load guild roles once per guild
    (async () => {
      try {
        const { data } = await supabase.functions.invoke("admin-discord", {
          body: { action: "list_roles", session_token: sessionToken, guild_id: guildId },
        });
        const map = new Map<string, { name: string; color: number; position: number }>();
        for (const r of (data?.roles || [])) {
          map.set(r.id, { name: r.name, color: r.color, position: r.position });
        }
        setRolesMap(map);
      } catch { /* noop */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  // Infinite scroll
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) loadMore(); },
      { rootMargin: "400px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  // Debounced server-side search (covers members not yet loaded by the scroll)
  useEffect(() => {
    const s = q.trim();
    if (!s) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const { data, error } = await supabase.functions.invoke("admin-discord", {
          body: {
            action: "search_members",
            session_token: sessionToken,
            guild_id: guildId,
            query: s,
          },
        });
        if (seq !== searchSeqRef.current) return;
        if (error || data?.error) {
          toast.error(data?.error || "Erreur de recherche");
          setSearchResults([]);
          return;
        }
        setSearchResults((data?.members as Member[]) || []);
      } finally {
        if (seq === searchSeqRef.current) setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q, guildId, sessionToken]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    let base: Member[];
    if (!s) {
      base = members;
    } else {
      const local = members.filter((m) =>
        (m.global_name || "").toLowerCase().includes(s) ||
        (m.username || "").toLowerCase().includes(s) ||
        (m.nick || "").toLowerCase().includes(s) ||
        m.id.includes(s)
      );
      const map = new Map<string, Member>();
      for (const m of local) map.set(m.id, m);
      for (const m of (searchResults || [])) if (!map.has(m.id)) map.set(m.id, m);
      base = Array.from(map.values());
    }

    if (roleFilter !== "all") {
      base = base.filter((m) => (m.roles || []).includes(roleFilter));
    }

    const sorted = [...base];
    const tsOrZero = (iso: string | null) => (iso ? new Date(iso).getTime() || 0 : 0);
    if (sortBy === "joined_desc") {
      sorted.sort((a, b) => tsOrZero(b.joined_at) - tsOrZero(a.joined_at));
    } else if (sortBy === "joined_asc") {
      sorted.sort((a, b) => tsOrZero(a.joined_at) - tsOrZero(b.joined_at));
    } else {
      sorted.sort((a, b) =>
        (a.global_name || a.username || "").localeCompare(b.global_name || b.username || "")
      );
    }
    return sorted;
  }, [members, q, searchResults, roleFilter, sortBy]);

  const availableRoles = useMemo(() => {
    return Array.from(rolesMap.entries())
      .filter(([id]) => id !== guildId)
      .map(([id, r]) => ({ id, ...r }))
      .sort((a, b) => b.position - a.position);
  }, [rolesMap, guildId]);

  const loadAll = useCallback(async () => {
    if (loadingAll || !hasMore || !cursor) return;
    setLoadingAll(true);
    try {
      let c: string | null = cursor;
      let more: boolean = hasMore;
      // Hard cap to avoid runaway loops
      for (let i = 0; i < 200 && more && c; i++) {
        if (inflightRef.current) { await new Promise((r) => setTimeout(r, 50)); continue; }
        inflightRef.current = true;
        try {
          const res = await fetchPage(c);
          setMembers((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...res.members.filter((m) => !seen.has(m.id))];
          });
          c = res.next_cursor;
          more = res.has_more;
          setCursor(c);
          setHasMore(more);
        } finally {
          inflightRef.current = false;
        }
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingAll(false);
    }
  }, [cursor, fetchPage, hasMore, loadingAll]);

  const formatDate = (iso: string | null) => {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }); }
    catch { return "—"; }
  };

  const displayedTotal = total ?? members.length;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Users className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">Membres</h2>
        <Button variant="ghost" size="icon" onClick={reload} disabled={loading}>
          <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
        </Button>
      </div>

      <p className="text-xs text-muted-foreground mb-3 truncate">{guildName}</p>

      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Rechercher un membre..."
          className="pl-9"
        />
      </div>

      <div className="grid grid-cols-2 gap-2 mb-3">
        <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
          <SelectTrigger className="h-9 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <ArrowDownWideNarrow size={12} className="text-primary shrink-0" />
              <SelectValue />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="joined_desc">Plus récents</SelectItem>
            <SelectItem value="joined_asc">Plus anciens</SelectItem>
            <SelectItem value="name_asc">Nom (A→Z)</SelectItem>
          </SelectContent>
        </Select>

        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="h-9 text-xs">
            <SelectValue placeholder="Tous les rôles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les rôles</SelectItem>
            {availableRoles.map((r) => (
              <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-sm text-muted-foreground flex-1 min-w-0 truncate">
          {loading
            ? "Chargement..."
            : q.trim()
              ? (searching
                  ? "Recherche…"
                  : `${filtered.length} résultat${filtered.length > 1 ? "s" : ""} sur ${displayedTotal.toLocaleString("fr-FR")} membre${displayedTotal > 1 ? "s" : ""}`)
              : (roleFilter !== "all"
                  ? `${filtered.length} avec ce rôle · ${members.length}/${displayedTotal.toLocaleString("fr-FR")} chargés`
                  : `${displayedTotal.toLocaleString("fr-FR")} membre${displayedTotal > 1 ? "s" : ""}${members.length < displayedTotal ? ` · ${members.length} chargés` : ""}`)}
        </p>
        {hasMore && members.length < displayedTotal && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs shrink-0"
            onClick={loadAll}
            disabled={loadingAll}
          >
            {loadingAll ? <Loader2 size={12} className="animate-spin mr-1" /> : null}
            Tout charger
          </Button>
        )}
      </div>

      {!loading && members.length === 0 && (
        <Card className="bg-card card-neon-border">
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Aucun membre récupéré. Vérifiez que l'intent privilégié "SERVER MEMBERS INTENT" est activé pour votre bot.
          </CardContent>
        </Card>
      )}

      <div className="space-y-2">
        {filtered.map((m) => {
          const name = m.nick || m.global_name || m.username || "—";
          return (
            <Card key={m.id} className="bg-card card-neon-border">
              <CardContent className="p-3 flex items-center gap-3">
                {m.avatar ? (
                  <img src={m.avatar} alt="" loading="lazy" className="w-10 h-10 rounded-full shrink-0" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-primary/20 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold truncate">{name}</p>
                    {m.is_bot && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-primary/20 text-primary">BOT</span>
                    )}
                  </div>
                  {m.username && m.username !== name && (
                    <p className="text-xs text-muted-foreground truncate">@{m.username}</p>
                  )}
                  {(() => {
                    const memberRoles = (m.roles || [])
                      .filter((rid) => rid !== guildId && rolesMap.has(rid))
                      .map((rid) => ({ id: rid, ...rolesMap.get(rid)! }))
                      .sort((a, b) => b.position - a.position);
                    if (memberRoles.length === 0) return null;
                    return (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {memberRoles.map((r) => {
                          const hex = r.color ? `#${r.color.toString(16).padStart(6, "0")}` : null;
                          return (
                            <span
                              key={r.id}
                              className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full border max-w-[140px]"
                              style={hex ? {
                                borderColor: `${hex}66`,
                                backgroundColor: `${hex}1f`,
                                color: hex,
                              } : { borderColor: "hsl(var(--border))", color: "hsl(var(--muted-foreground))" }}
                              title={r.name}
                            >
                              <span
                                className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: hex || "hsl(var(--muted-foreground))" }}
                              />
                              <span className="truncate">{r.name}</span>
                            </span>
                          );
                        })}
                      </div>
                    );
                  })()}
                  <p className="text-[11px] text-muted-foreground mt-1">Rejoint le {formatDate(m.joined_at)}</p>
                </div>
                <button
                  onClick={() => { navigator.clipboard.writeText(m.id); toast.success("ID copié"); }}
                  className="text-muted-foreground hover:text-primary"
                  aria-label="Copier l'ID"
                >
                  <Copy size={14} />
                </button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Infinite scroll sentinel — only meaningful when not searching */}
      {!q.trim() && hasMore && !loading && (
        <div ref={sentinelRef} className="py-6 flex justify-center">
          {loadingMore ? (
            <Loader2 size={18} className="animate-spin text-primary" />
          ) : (
            <span className="text-xs text-muted-foreground">Faites défiler pour charger plus…</span>
          )}
        </div>
      )}

      {!hasMore && members.length > 0 && !q.trim() && (
        <p className="text-center text-xs text-muted-foreground py-6">
          Tous les membres ont été chargés
        </p>
      )}
    </div>
  );
};

export default AdminDiscordGuildMembers;
