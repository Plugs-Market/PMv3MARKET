import { useEffect, useState, useRef } from "react";
import { ArrowLeft, Plus, Trash2, Upload, Loader2, Smile, Sticker as StickerIcon, Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import {
  fetchStickerLibrary,
  createStickerPack as createStickerPackFn,
  updateStickerPackCover,
  removeStickerPack,
  addStickers as addStickersFn,
  removeSticker,
  createEmojiPack as createEmojiPackFn,
  removeEmojiPack,
  addEmoji as addEmojiFn,
  removeEmoji,
} from "@/lib/stickers/stickers-admin.functions";

async function toUpload(file: File) {
  const buffer = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return { name: file.name, type: file.type, data: btoa(binary) };
}


interface StickerPack { id: string; name: string; cover_url: string | null; is_active: boolean; }
interface Sticker { id: string; pack_id: string; image_url: string; }
interface EmojiPack { id: string; name: string; is_active: boolean; }
interface CustomEmoji { id: string; pack_id: string; shortcode: string; image_url: string; }

export default function AdminStickers({ onBack }: { onBack: () => void }) {
  const { user } = useAuth();
  const readOnly = user?.grade !== "Admin";

  const [tab, setTab] = useState<"stickers" | "emojis">("stickers");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [packs, setPacks] = useState<StickerPack[]>([]);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [ePacks, setEPacks] = useState<EmojiPack[]>([]);
  const [emojis, setEmojis] = useState<CustomEmoji[]>([]);

  const [activePackId, setActivePackId] = useState<string | null>(null);
  const [activeEPackId, setActiveEPackId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const updateCoverInputRef = useRef<HTMLInputElement>(null);
  const emojiFileRef = useRef<HTMLInputElement>(null);

  const token = () => localStorage.getItem("plugs_market_token") || "";

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.functions.invoke("admin-stickers", {
      body: { action: "list_all", session_token: token() },
    });
    if (data?.success) {
      setPacks(data.sticker_packs);
      setStickers(data.stickers);
      setEPacks(data.emoji_packs);
      setEmojis(data.emojis);
      if (!activePackId && data.sticker_packs[0]) setActivePackId(data.sticker_packs[0].id);
      if (!activeEPackId && data.emoji_packs[0]) setActiveEPackId(data.emoji_packs[0].id);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const createStickerPack = async () => {
    const name = window.prompt("Nom du pack de stickers :");
    if (!name) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("action", "create_sticker_pack");
    fd.append("session_token", token());
    fd.append("name", name);
    const cover = coverInputRef.current?.files?.[0];
    if (cover) fd.append("cover", cover);
    const result = await callForm(fd);
    if (result?.pack?.id) setActivePackId(result.pack.id);
    if (coverInputRef.current) coverInputRef.current.value = "";
    await load();
    setBusy(false);
  };

  const deleteStickerPack = async (id: string) => {
    if (!confirm("Supprimer ce pack et tous ses stickers ?")) return;
    setBusy(true);
    await supabase.functions.invoke("admin-stickers", { body: { action: "delete_sticker_pack", pack_id: id, session_token: token() } });
    if (activePackId === id) setActivePackId(null);
    await load();
    setBusy(false);
  };

  const addStickers = async (files: FileList | null) => {
    if (!files || !files.length || !activePackId) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("action", "add_stickers");
      fd.append("session_token", token());
      fd.append("pack_id", activePackId);
      Array.from(files).forEach((f) => fd.append("files", f));
      await callForm(fd);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await load();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Upload impossible");
    } finally {
      setBusy(false);
    }
  };

  const deleteSticker = async (id: string) => {
    setBusy(true);
    await supabase.functions.invoke("admin-stickers", { body: { action: "delete_sticker", sticker_id: id, session_token: token() } });
    await load();
    setBusy(false);
  };

  const updatePackCover = async (file: File) => {
    if (!activePackId) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("action", "update_sticker_pack_cover");
      fd.append("session_token", token());
      fd.append("pack_id", activePackId);
      fd.append("cover", file);
      await callForm(fd);
      await load();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Upload impossible");
    } finally {
      setBusy(false);
    }
  };

  const createEmojiPack = async () => {
    const name = window.prompt("Nom du pack d'emojis :");
    if (!name) return;
    setBusy(true);
    const { data } = await supabase.functions.invoke("admin-stickers", { body: { action: "create_emoji_pack", name, session_token: token() } });
    if (data?.pack?.id) setActiveEPackId(data.pack.id);
    await load();
    setBusy(false);
  };

  const deleteEmojiPack = async (id: string) => {
    if (!confirm("Supprimer ce pack d'emojis ?")) return;
    setBusy(true);
    await supabase.functions.invoke("admin-stickers", { body: { action: "delete_emoji_pack", pack_id: id, session_token: token() } });
    if (activeEPackId === id) setActiveEPackId(null);
    await load();
    setBusy(false);
  };

  const addEmoji = async (file: File) => {
    if (!activeEPackId) return;
    const shortcode = window.prompt("Shortcode de l'emoji (ex: fire) :");
    if (!shortcode) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("action", "add_emoji");
      fd.append("session_token", token());
      fd.append("pack_id", activeEPackId);
      fd.append("shortcode", shortcode);
      fd.append("file", file);
      await callForm(fd);
      if (emojiFileRef.current) emojiFileRef.current.value = "";
      await load();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Upload impossible");
    } finally {
      setBusy(false);
    }
  };

  const deleteEmoji = async (id: string) => {
    setBusy(true);
    await supabase.functions.invoke("admin-stickers", { body: { action: "delete_emoji", emoji_id: id, session_token: token() } });
    await load();
    setBusy(false);
  };

  const callForm = async (fd: FormData) => {
    const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-stickers`;
    const res = await fetch(url, { method: "POST", headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY }, body: fd });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success === false) throw new Error(data?.error || "Upload impossible");
    return data;
  };

  const packStickers = stickers.filter((s) => s.pack_id === activePackId);
  const packEmojis = emojis.filter((e) => e.pack_id === activeEPackId);

  return (
    <div className="px-4 py-4 max-w-2xl mx-auto pb-24">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={18} /></Button>
        <h1 className="text-lg font-bold">Stickers & Emojis</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-4 bg-card/50 p-1 rounded-xl">
        <button
          onClick={() => setTab("stickers")}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-colors ${tab === "stickers" ? "bg-primary/20 text-primary" : "text-muted-foreground"}`}
        >
          <StickerIcon size={16} /> Stickers
        </button>
        <button
          onClick={() => setTab("emojis")}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-colors ${tab === "emojis" ? "bg-primary/20 text-primary" : "text-muted-foreground"}`}
        >
          <Smile size={16} /> Emojis
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : tab === "stickers" ? (
        <div className="space-y-4">
          {!readOnly && (
            <div className="bg-card/60 border border-border/40 rounded-xl p-3 space-y-2">
              <p className="text-xs font-medium">Nouveau pack</p>
              <input ref={coverInputRef} type="file" accept="image/*" className="text-xs w-full" />
              <Button size="sm" onClick={createStickerPack} disabled={busy} className="w-full rounded-full">
                <Plus size={14} className="mr-1" /> Créer un pack
              </Button>
            </div>
          )}

          {packs.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-6">Aucun pack</p>
          ) : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {packs.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setActivePackId(p.id)}
                    className={`shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs ${
                      activePackId === p.id ? "bg-primary/20 border-primary text-primary" : "bg-card/40 border-border/40"
                    }`}
                  >
                    {p.cover_url && <img src={p.cover_url} alt="" className="w-5 h-5 rounded-sm object-cover" />}
                    {p.name}
                  </button>
                ))}
              </div>

              {activePackId && (
                <div className="bg-card/60 border border-border/40 rounded-xl p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {packs.find((p) => p.id === activePackId)?.cover_url ? (
                        <img src={packs.find((p) => p.id === activePackId)!.cover_url!} alt="" className="w-8 h-8 rounded-lg object-cover border border-border/40" />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-background/60 border border-dashed border-border/40 flex items-center justify-center">
                          <ImageIcon size={14} className="text-muted-foreground" />
                        </div>
                      )}
                      <p className="text-sm font-semibold truncate">{packs.find((p) => p.id === activePackId)?.name}</p>
                    </div>
                    {!readOnly && (
                      <div className="flex gap-1.5 shrink-0">
                        <input ref={updateCoverInputRef} type="file" accept="image/png,image/webp,image/gif,image/jpeg" className="hidden"
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) updatePackCover(f); e.currentTarget.value = ""; }} />
                        <Button size="sm" variant="outline" onClick={() => updateCoverInputRef.current?.click()} disabled={busy} className="rounded-full">
                          <ImageIcon size={12} className="mr-1" /> Icône
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => deleteStickerPack(activePackId)} disabled={busy} className="rounded-full">
                          <Trash2 size={12} />
                        </Button>
                      </div>
                    )}
                  </div>

                  {!readOnly && (
                    <div>
                      <input ref={fileInputRef} type="file" multiple accept="image/png,image/webp,image/gif,image/jpeg" className="hidden"
                        onChange={(e) => addStickers(e.target.files)} />
                      <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={busy} className="rounded-full w-full">
                        {busy ? <Loader2 size={14} className="animate-spin mr-1" /> : <Upload size={14} className="mr-1" />}
                        Ajouter des stickers (PNG/WEBP/GIF/JPG)
                      </Button>
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-2">
                    {packStickers.map((s) => (
                      <div key={s.id} className="relative aspect-square bg-background/60 rounded-lg p-1 group">
                        <img src={s.image_url} alt="" className="w-full h-full object-contain" />
                        {!readOnly && (
                          <button onClick={() => deleteSticker(s.id)}
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <Trash2 size={10} />
                          </button>
                        )}
                      </div>
                    ))}
                    {packStickers.length === 0 && (
                      <p className="col-span-4 text-center text-xs text-muted-foreground py-4">Pack vide</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {!readOnly && (
            <Button size="sm" onClick={createEmojiPack} disabled={busy} className="w-full rounded-full">
              <Plus size={14} className="mr-1" /> Créer un pack d'emojis
            </Button>
          )}

          {ePacks.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-6">Aucun pack</p>
          ) : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {ePacks.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setActiveEPackId(p.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-full border text-xs ${
                      activeEPackId === p.id ? "bg-primary/20 border-primary text-primary" : "bg-card/40 border-border/40"
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>

              {activeEPackId && (
                <div className="bg-card/60 border border-border/40 rounded-xl p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">{ePacks.find((p) => p.id === activeEPackId)?.name}</p>
                    {!readOnly && (
                      <Button size="sm" variant="destructive" onClick={() => deleteEmojiPack(activeEPackId)} disabled={busy} className="rounded-full">
                        <Trash2 size={12} className="mr-1" /> Supprimer pack
                      </Button>
                    )}
                  </div>

                  {!readOnly && (
                    <div>
                      <input ref={emojiFileRef} type="file" accept="image/png,image/webp,image/gif,image/jpeg" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) addEmoji(f); }} />
                      <Button size="sm" variant="outline" onClick={() => emojiFileRef.current?.click()} disabled={busy} className="rounded-full w-full">
                        <ImageIcon size={14} className="mr-1" /> Ajouter un emoji
                      </Button>
                    </div>
                  )}

                  <div className="grid grid-cols-6 gap-2">
                    {packEmojis.map((e) => (
                      <div key={e.id} className="relative aspect-square bg-background/60 rounded-lg p-1 group">
                        <img src={e.image_url} alt={e.shortcode} className="w-full h-full object-contain" />
                        <p className="absolute bottom-0 left-0 right-0 text-[8px] text-center truncate bg-background/80 rounded-b">:{e.shortcode}:</p>
                        {!readOnly && (
                          <button onClick={() => deleteEmoji(e.id)}
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <Trash2 size={10} />
                          </button>
                        )}
                      </div>
                    ))}
                    {packEmojis.length === 0 && (
                      <p className="col-span-6 text-center text-xs text-muted-foreground py-4">Pack vide</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
