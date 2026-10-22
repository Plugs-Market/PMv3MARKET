import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSupportLive } from "@/lib/telegram-support-live/useSupportLive";
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { tgSupportMyConversations } from "@/lib/telegram-support-participant/participant.functions";
import { Button } from "@/components/ui/button";
import { useTelegram } from "@/hooks/useTelegram";

const getToken = () => (typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") || "" : "");

export function useTgSupportInbox(enabled = true) {
  const qc = useQueryClient();
  useSupportLive("tg-support-inbox", () => qc.invalidateQueries({ queryKey: ["tg-support-inbox"] }), enabled);
  return useQuery({
    queryKey: ["tg-support-inbox"],
    queryFn: () => tgSupportMyConversations({ data: { token: getToken() } }),
    enabled: enabled && typeof window !== "undefined" && !!getToken(),
    staleTime: 5000,
  });
}

function fmt(d: string) {
  const t = new Date(d);
  const same = t.toDateString() === new Date().toDateString();
  return same ? t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : t.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

export default function TelegramSupportInbox() {
  const router = useRouter();
  const { isTelegram } = useTelegram();
  const { data, isLoading } = useTgSupportInbox();
  const list = (data as any)?.conversations || [];
  return (
    <div className="min-h-screen bg-background px-4 pt-4 pb-28 max-w-[480px] mx-auto">
      <div className="flex items-center gap-3 mb-4">
        {!isTelegram && <Button variant="outline" size="icon" onClick={() => router.history.back()} className="shrink-0 rounded-full" aria-label="Retour">
          <ArrowLeft size={18} className="text-foreground" />
        </Button>}
        <h1 className="text-lg font-bold text-foreground">Support Telegram</h1>
      </div>
      {isLoading ? (
        <p className="text-muted-foreground text-sm">Chargement…</p>
      ) : (data as any)?.success === false ? (
        <p className="text-destructive text-sm">{(data as any).error}</p>
      ) : list.length === 0 ? (
        <div className="text-center text-muted-foreground text-sm py-12">
          <MessageCircle className="mx-auto mb-2 opacity-50" />
          Aucune conversation ne t'est assignée.
        </div>
      ) : (
        <div className="space-y-2">
          {list.map((c: any) => {
            const name = c.title || "Conversation";
            return (
              <Link
                key={c.id}
                to="/support-telegram/$id"
                params={{ id: c.id }}
                className="flex items-center gap-3 p-3 rounded-xl bg-card card-neon-border"
              >
                <div className="w-10 h-10 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold shrink-0">
                  {name.replace("@", "").charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium text-foreground truncate">{name}</span>
                    <span className="text-xs text-muted-foreground shrink-0">{fmt(c.last_message_at)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-sm text-muted-foreground truncate">{c.last_message_preview || ""}</span>
                    {c.unread_count > 0 && (
                      <span className="text-xs bg-primary text-primary-foreground rounded-full px-2 shrink-0">{c.unread_count}</span>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
