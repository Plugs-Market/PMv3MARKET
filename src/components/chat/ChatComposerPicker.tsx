import { useEffect, useState, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { Smile, Sticker, Film, Search, Loader2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface StickerPack { id: string; name: string; cover_url: string | null; }
interface Sticker { id: string; pack_id: string; image_url: string; }
interface EmojiPack { id: string; name: string; }
interface CustomEmoji { id: string; pack_id: string; shortcode: string; image_url: string; }
interface Gif { id: string; preview: string; url: string; title: string; }

interface Props {
  open: boolean;
  onClose: () => void;
  onPickEmoji: (char: string) => void;
  onPickCustomEmoji: (emoji: CustomEmoji) => void;
  onPickSticker: (s: Sticker) => void;
  onPickGif: (g: Gif) => void;
}

// Module-level cache to keep GIFs across picker open/close
const gifCache = new Map<string, { ts: number; gifs: Gif[] }>();
const GIF_TTL = 5 * 60 * 1000;


const STANDARD_EMOJIS: { label: string; chars: string[] }[] = [
  { label: "Sourires", chars: "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴".split(" ") },
  { label: "Cœurs", chars: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ 💌".split(" ") },
  { label: "Gestes", chars: "👍 👎 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 🖕 👇 ☝️ 👋 🤚 🖐️ ✋ 🖖 👏 🙌 🤝 🙏 ✊ 👊 🤛 🤜 💪 🫶".split(" ") },
  { label: "Animaux", chars: "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🦄 🐝 🦋 🐢 🐍 🐙 🦑 🦞 🐳 🐬 🐊".split(" ") },
  { label: "Bouffe", chars: "🍎 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥒 🌽 🥕 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🍝 🍜 🍣 🍤 🍦 🍩 🍪 🎂 🍫 🍬 🍭".split(" ") },
  { label: "Objets", chars: "🔥 ✨ 🌟 ⭐ 💫 💥 💦 💨 💯 🚀 💎 🎉 🎊 🎁 🏆 🥇 🎮 🎲 🎯 ⚽ 🏀 💰 💸 💳 🔑 🔒 🛒 📱 💻 ⌨️ 🖱️ 🎧 🎬 📸".split(" ") },
];

export default function ChatComposerPicker({ open, onClose, onPickEmoji, onPickCustomEmoji, onPickSticker, onPickGif }: Props) {
  const [tab, setTab] = useState<"emoji" | "sticker" | "gif">("emoji");
  const [stickerPacks, setStickerPacks] = useState<StickerPack[]>([]);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [emojiPacks, setEmojiPacks] = useState<EmojiPack[]>([]);
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>([]);
  const [activeStickerPack, setActiveStickerPack] = useState<string | null>(null);
  const [emojiQuery, setEmojiQuery] = useState("");

  const [gifQuery, setGifQuery] = useState("");
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [loadingGifs, setLoadingGifs] = useState(false);
  const gifDebounceRef = useRef<number | null>(null);
  const lastFetchedRef = useRef<string>("__init__");

  // Load packs once
  useEffect(() => {
    if (!open) return;
    let cancel = false;
    (async () => {
      const [sp, st, ep, ce] = await Promise.all([
        supabase.from("sticker_packs").select("id, name, cover_url").eq("is_active", true).order("position"),
        supabase.from("stickers").select("id, pack_id, image_url").order("position"),
        supabase.from("custom_emoji_packs").select("id, name").eq("is_active", true).order("position"),
        supabase.from("custom_emojis").select("id, pack_id, shortcode, image_url").order("position"),
      ]);
      if (cancel) return;
      setStickerPacks(sp.data || []);
      setStickers(st.data || []);
      setEmojiPacks(ep.data || []);
      setCustomEmojis(ce.data || []);
      if ((sp.data || []).length > 0) setActiveStickerPack((sp.data as any)[0].id);
    })();
    return () => { cancel = true; };
  }, [open]);

  // Prefetch trending dès l'ouverture (avant même le tab GIF) + cache module
  useEffect(() => {
    if (!open) return;
    const cached = gifCache.get("trending");
    if (cached && Date.now() - cached.ts < GIF_TTL) {
      setGifs(cached.gifs);
      lastFetchedRef.current = "trending";
      return;
    }
    (async () => {
      try {
        const { data } = await supabase.functions.invoke("tenor-search", {
          body: { action: "trending", limit: 24 },
        });
        if (data?.success) {
          const list = data.gifs || [];
          gifCache.set("trending", { ts: Date.now(), gifs: list });
          setGifs(list);
          lastFetchedRef.current = "trending";
        }
      } catch {}
    })();
  }, [open]);

  // Search debounced
  useEffect(() => {
    if (!open || tab !== "gif") return;
    if (gifDebounceRef.current) window.clearTimeout(gifDebounceRef.current);
    gifDebounceRef.current = window.setTimeout(async () => {
      const q = gifQuery.trim();
      const key = q ? `s:${q}` : "trending";
      if (lastFetchedRef.current === key) return;
      const cached = gifCache.get(key);
      if (cached && Date.now() - cached.ts < GIF_TTL) {
        setGifs(cached.gifs);
        lastFetchedRef.current = key;
        return;
      }
      lastFetchedRef.current = key;
      setLoadingGifs(true);
      try {
        const { data } = await supabase.functions.invoke("tenor-search", {
          body: { action: q ? "search" : "trending", q, limit: 24 },
        });
        if (data?.success) {
          const list = data.gifs || [];
          gifCache.set(key, { ts: Date.now(), gifs: list });
          setGifs(list);
        }
      } finally {
        setLoadingGifs(false);
      }
    }, 250);
    return () => { if (gifDebounceRef.current) window.clearTimeout(gifDebounceRef.current); };
  }, [open, tab, gifQuery]);



  const stickersByPack = useMemo(() => {
    const map = new Map<string, Sticker[]>();
    stickers.forEach((s) => {
      const arr = map.get(s.pack_id) || [];
      arr.push(s);
      map.set(s.pack_id, arr);
    });
    return map;
  }, [stickers]);

  const emojisByPack = useMemo(() => {
    const map = new Map<string, CustomEmoji[]>();
    customEmojis.forEach((e) => {
      const arr = map.get(e.pack_id) || [];
      arr.push(e);
      map.set(e.pack_id, arr);
    });
    return map;
  }, [customEmojis]);

  if (!open) return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[9998]"
        onClick={onClose}
      />
    <div
      className="fixed left-2 right-2 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-2xl bg-card/95 backdrop-blur-xl border border-border/60 rounded-2xl shadow-2xl overflow-hidden z-[9999]"
      style={{ height: 340, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)' }}
      onMouseDown={(e) => {
        const target = e.target as HTMLElement;
        if (!target.closest('input, textarea')) e.preventDefault();
      }}
    >
      {/* Tabs header */}
      <div className="flex items-center justify-between px-2 pt-2 border-b border-border/40">
        <div className="flex gap-1">
          {[
            { id: "emoji" as const, icon: Smile, label: "Emoji" },
            { id: "sticker" as const, icon: Sticker, label: "Stickers" },
            { id: "gif" as const, icon: Film, label: "GIF" },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  active ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>
        <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground rounded-md">
          <X size={16} />
        </button>
      </div>

      {/* Content */}
      <div className="h-[294px] overflow-y-auto overscroll-contain">
        {tab === "emoji" && (
          <div className="flex flex-col h-full">
            <div className="p-2 border-b border-border/40">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={emojiQuery}
                  onChange={(e) => setEmojiQuery(e.target.value)}
                  placeholder="Rechercher un emoji…"
                  className="w-full bg-background/60 border border-border/50 rounded-lg pl-8 pr-3 py-1.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-primary/40 [font-size:16px_!important]"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-2 py-2 space-y-3">
              {(() => {
                const q = emojiQuery.trim().toLowerCase();
                return (
                  <>
                    {/* Custom emoji packs FIRST */}
                    {emojiPacks.map((p) => {
                      const list = (emojisByPack.get(p.id) || []).filter((e) => !q || e.shortcode.toLowerCase().includes(q));
                      if (!list.length) return null;
                      return (
                        <div key={p.id}>
                          <p className="text-[10px] uppercase tracking-wide text-primary px-1 mb-1">{p.name}</p>
                          <div className="grid grid-cols-8 gap-1">
                            {list.map((e) => (
                              <button
                                key={e.id}
                                onClick={() => onPickCustomEmoji(e)}
                                title={`:${e.shortcode}:`}
                                className="aspect-square flex items-center justify-center hover:bg-accent/40 active:bg-accent/60 rounded-md p-1"
                              >
                                <img src={e.image_url} alt={e.shortcode} className="w-full h-full object-contain" />
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}

                    {/* Standard emojis */}
                    {STANDARD_EMOJIS.map((cat) => {
                      const chars = q ? cat.chars.filter((c) => cat.label.toLowerCase().includes(q)) : cat.chars;
                      if (!chars.length) return null;
                      return (
                        <div key={cat.label}>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground px-1 mb-1">{cat.label}</p>
                          <div className="grid grid-cols-8 gap-1">
                            {chars.map((c) => (
                              <button
                                key={c}
                                onClick={() => onPickEmoji(c)}
                                className="aspect-square flex items-center justify-center text-xl hover:bg-accent/40 active:bg-accent/60 rounded-md"
                              >
                                {c}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {tab === "sticker" && (
          <div className="flex flex-col h-full">
            <div className="flex-1 overflow-y-auto px-2 py-2">
              {stickerPacks.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground py-8">Aucun pack de stickers disponible</p>
              ) : (
                (() => {
                  const pack = stickerPacks.find((p) => p.id === activeStickerPack) || stickerPacks[0];
                  const list = stickersByPack.get(pack?.id || "") || [];
                  return (
                    <div className="grid grid-cols-4 gap-2">
                      {list.length === 0 ? (
                        <p className="col-span-4 text-center text-xs text-muted-foreground py-6">Pack vide</p>
                      ) : (
                        list.map((s) => (
                          <button
                            key={s.id}
                            onClick={() => onPickSticker(s)}
                            className="aspect-square rounded-lg hover:bg-accent/40 active:bg-accent/60 p-1 flex items-center justify-center"
                          >
                            <img src={s.image_url} alt="sticker" loading="lazy" className="w-full h-full object-contain" />
                          </button>
                        ))
                      )}
                    </div>
                  );
                })()
              )}
            </div>
            {stickerPacks.length > 0 && (
              <div className="border-t border-border/40 px-2 py-1.5 flex gap-1.5 overflow-x-auto">
                {stickerPacks.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setActiveStickerPack(p.id)}
                    className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                      activeStickerPack === p.id ? "bg-primary/25 ring-1 ring-primary/40" : "bg-background/40 hover:bg-accent/40"
                    }`}
                    title={p.name}
                  >
                    {p.cover_url ? (
                      <img src={p.cover_url} alt={p.name} className="w-full h-full object-cover rounded-lg" />
                    ) : (
                      <Sticker size={16} className="text-muted-foreground" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "gif" && (
          <div className="flex flex-col h-full">
            <div className="p-2 border-b border-border/40">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={gifQuery}
                  onChange={(e) => setGifQuery(e.target.value)}
                  placeholder="Rechercher un GIF…"
                  className="w-full bg-background/60 border border-border/50 rounded-lg pl-8 pr-3 py-1.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-primary/40 [font-size:16px_!important]"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {loadingGifs ? (
                <div className="h-full flex items-center justify-center"><Loader2 size={20} className="animate-spin text-primary" /></div>
              ) : gifs.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground py-8">Aucun GIF</p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {gifs.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => onPickGif(g)}
                      className="rounded-lg overflow-hidden bg-background/40 hover:ring-2 hover:ring-primary/40 transition-all"
                    >
                      <img src={g.preview} alt={g.title} loading="lazy" className="w-full h-auto object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
    </>,
    document.body
  );
}
