import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Bot, Send, Plus, Trash2, Loader2, MessageSquare } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";

type Msg = { id?: string; role: "user" | "assistant"; content: string };
type Conv = { id: string; title: string; updated_at: string };

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const ENDPOINT = `${SUPABASE_URL}/functions/v1/admin-ai-chat`;

const AdminAIAssistant = ({ onBack }: { onBack: () => void }) => {
  const [conversations, setConversations] = useState<Conv[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const token = () => localStorage.getItem("plugs_market_token");

  const call = async (body: Record<string, unknown>) => {
    const resp = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      },
      body: JSON.stringify({ session_token: token(), ...body }),
    });
    return resp;
  };

  const loadConversations = async () => {
    const r = await call({ action: "list_conversations" });
    const j = await r.json();
    if (j.conversations) setConversations(j.conversations);
  };

  const openConversation = async (id: string) => {
    setActiveId(id);
    setShowSidebar(false);
    setLoading(true);
    const r = await call({ action: "get_messages", conversation_id: id });
    const j = await r.json();
    setMessages(j.messages || []);
    setLoading(false);
  };

  const newConversation = () => {
    setActiveId(null);
    setMessages([]);
    setShowSidebar(false);
  };

  const deleteConv = async (id: string) => {
    if (!confirm("Supprimer cette conversation ?")) return;
    await call({ action: "delete_conversation", conversation_id: id });
    if (activeId === id) newConversation();
    loadConversations();
  };

  useEffect(() => { loadConversations(); }, []);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streaming]);

  const send = async () => {
    const text = input.trim();
    if (!text || streaming) return;
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: text }, { role: "assistant", content: "" }]);
    setStreaming(true);
    try {
      const resp = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${PUBLISHABLE_KEY}`,
        },
        body: JSON.stringify({
          session_token: token(),
          action: "send",
          conversation_id: activeId,
          message: text,
        }),
      });

      if (!resp.ok || !resp.body) {
        const j = await resp.json().catch(() => ({}));
        toast.error(j.error || "Erreur IA");
        setMessages((prev) => prev.slice(0, -1));
        setStreaming(false);
        return;
      }

      const convId = resp.headers.get("X-Conversation-Id");
      if (convId && !activeId) setActiveId(convId);

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let assistant = "";
      let done = false;

      while (!done) {
        const { value, done: d } = await reader.read();
        if (d) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) !== -1) {
          let line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;
          const js = line.slice(6).trim();
          if (js === "[DONE]") { done = true; break; }
          try {
            const p = JSON.parse(js);
            const c = p.choices?.[0]?.delta?.content;
            if (typeof c === "string") {
              assistant += c;
              setMessages((prev) => {
                const copy = [...prev];
                copy[copy.length - 1] = { role: "assistant", content: assistant };
                return copy;
              });
            }
          } catch { buf = line + "\n" + buf; break; }
        }
      }
      loadConversations();
    } catch (e) {
      console.error(e);
      toast.error("Erreur de connexion");
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setStreaming(false);
    }
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-3xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Bot className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Assistant IA</h2>
        <Button variant="outline" size="sm" onClick={() => setShowSidebar((s) => !s)}>
          <MessageSquare size={16} />
        </Button>
        <Button variant="outline" size="sm" onClick={newConversation}>
          <Plus size={16} />
        </Button>
      </div>

      {showSidebar && (
        <div className="mb-4 rounded-lg border border-border bg-card/50 p-2 max-h-64 overflow-auto">
          {conversations.length === 0 && (
            <p className="text-sm text-muted-foreground p-2">Aucune conversation.</p>
          )}
          {conversations.map((c) => (
            <div key={c.id} className="flex items-center gap-2">
              <button
                onClick={() => openConversation(c.id)}
                className={`flex-1 text-left text-sm p-2 rounded hover:bg-muted truncate ${activeId === c.id ? "bg-muted" : ""}`}
              >
                {c.title}
              </button>
              <Button variant="ghost" size="icon" onClick={() => deleteConv(c.id)}>
                <Trash2 size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div
        ref={scrollRef}
        className="rounded-lg border border-border bg-card/30 p-4 mb-3 min-h-[400px] max-h-[55vh] overflow-y-auto space-y-4"
      >
        {messages.length === 0 && !loading && (
          <div className="text-center text-muted-foreground py-12">
            <Bot size={40} className="mx-auto mb-3 opacity-50" />
            <p className="text-sm">Demande-moi de rédiger un texte, traduire, donner un conseil...</p>
            <p className="text-xs mt-2 opacity-70">Modèle : Gemini Flash Lite · Limite 10/min · 200/jour</p>
          </div>
        )}
        {loading && <Loader2 className="animate-spin mx-auto text-primary" />}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
              m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
            }`}>
              {m.role === "assistant" ? (
                <div className="prose prose-sm dark:prose-invert max-w-none break-words">
                  <ReactMarkdown>{m.content || "…"}</ReactMarkdown>
                </div>
              ) : (
                <p className="whitespace-pre-wrap">{m.content}</p>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-2 items-end">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
          }}
          placeholder="Écris ton message…"
          rows={2}
          className="resize-none"
          disabled={streaming}
        />
        <Button onClick={send} disabled={streaming || !input.trim()} size="icon" className="h-auto self-stretch">
          {streaming ? <Loader2 className="animate-spin" size={18} /> : <Send size={18} />}
        </Button>
      </div>
    </div>
  );
};

export default AdminAIAssistant;
