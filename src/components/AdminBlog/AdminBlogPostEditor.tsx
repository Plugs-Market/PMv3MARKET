import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileText, Save, Eye, Upload, Image as ImageIcon, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { BlogCategory, BlogPost } from "@/lib/blog";
import { markdownUser } from "@/lib/markdownUser";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import CategoryCascader from "@/components/blog/CategoryCascader";

const AdminBlogPostEditor = ({ postId, onBack }: { postId: string | null; onBack: () => void }) => {
  const { user } = useAuth();
  const isDemo = user?.grade === "Demo Admin";
  const [cats, setCats] = useState<BlogCategory[]>([]);
  const [title, setTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [content, setContent] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [cover, setCover] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [isPublished, setIsPublished] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [loading, setLoading] = useState(!!postId);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadCover = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) { toast.error("Image trop lourde (max 10 Mo)"); return; }
    setUploadingCover(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await supabase.functions.invoke("admin-blog", {
        body: { action: "create_blog_cover_upload_url", session_token: token, file_name: file.name },
      });
      if (!data?.success || !data?.signedUrl) { toast.error(data?.error || "Upload impossible"); return; }
      const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
      const uploadUrl = data.signedUrl.startsWith("http") ? data.signedUrl : `${supabaseUrl}/storage/v1${data.signedUrl}`;
      const res = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "image/jpeg", "x-upsert": "false" },
        body: file,
      });
      if (!res.ok) { toast.error(`Erreur upload (${res.status})`); return; }
      setCover(data.public_url);
      toast.success("Image téléversée");
    } finally {
      setUploadingCover(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) uploadCover(f);
  };

  const handleLibrarySelect = (items: MediaLibraryItem[]) => {
    const img = items.find((i) => i.type === "image");
    if (img) { setCover(img.url); toast.success("Image sélectionnée"); }
  };

  useEffect(() => {
    (async () => {
      const token = localStorage.getItem("plugs_market_token");
      const c = await supabase.functions.invoke("admin-blog", { body: { action: "list_categories", session_token: token } });
      if (c.data?.success) setCats(c.data.items || []);
      if (postId) {
        const p = await supabase.functions.invoke("admin-blog", { body: { action: "get_post", session_token: token, id: postId } });
        if (p.data?.success && p.data.item) {
          const post: BlogPost = p.data.item;
          setTitle(post.title);
          setExcerpt(post.excerpt || "");
          setContent(post.content || "");
          setCategoryId(post.category_id || "");
          setCover(post.cover_image_url || "");
          setAuthorName(post.author_name || "");
          setIsPublished(post.is_published);
        }
        setLoading(false);
      }
    })();
  }, [postId]);

  const save = async () => {
    if (!title.trim()) { toast.error("Titre requis"); return; }
    setSaving(true);
    const token = localStorage.getItem("plugs_market_token");
    const payload = {
      title, content, excerpt,
      category_id: categoryId || null,
      cover_image_url: cover || null,
      author_name: authorName,
      is_published: isPublished,
    };
    const action = postId ? "update_post" : "create_post";
    const { data } = await supabase.functions.invoke("admin-blog", {
      body: { action, session_token: token, id: postId, ...payload },
    });
    setSaving(false);
    if (!data?.success) { toast.error(data?.error || "Erreur"); return; }
    toast.success(postId ? "Enregistré" : "Article créé");
    onBack();
  };

  if (loading) return <div className="px-4 py-6"><p className="text-muted-foreground text-center">Chargement…</p></div>;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <FileText className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">{postId ? "Modifier" : "Nouvel article"}</h2>
      </div>

      <div className="space-y-4">
        <div>
          <label className="text-xs text-muted-foreground">Titre</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre" disabled={isDemo} />
        </div>

        <div>
          <label className="text-xs text-muted-foreground">Catégorie</label>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={isDemo}
            className="w-full bg-background border border-border rounded-md px-2 py-2 text-sm">
            <option value="">— Aucune —</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        <div>
          <label className="text-xs text-muted-foreground">Auteur</label>
          <Input value={authorName} onChange={(e) => setAuthorName(e.target.value)} placeholder="Admin" disabled={isDemo} />
        </div>

        <div>
          <label className="text-xs text-muted-foreground">Image de couverture</label>
          {cover && (
            <div className="relative mt-1 mb-2 rounded-md overflow-hidden border border-border">
              <img src={cover} alt="Couverture" className="w-full max-h-48 object-cover" />
              <button
                type="button"
                onClick={() => setCover("")}
                disabled={isDemo}
                className="absolute top-1 right-1 bg-background/80 hover:bg-destructive hover:text-destructive-foreground rounded-full p-1 disabled:opacity-40"
                aria-label="Retirer"
              ><X size={14} /></button>
            </div>
          )}
          <div className="flex gap-2 flex-wrap">
            <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isDemo || uploadingCover}>
              {uploadingCover ? <Loader2 size={14} className="mr-1 animate-spin" /> : <Upload size={14} className="mr-1" />}
              Appareil
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)} disabled={isDemo || uploadingCover}>
              <ImageIcon size={14} className="mr-1" />Bibliothèque
            </Button>
          </div>
          <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={handleFile} />
          <Input className="mt-2" value={cover} onChange={(e) => setCover(e.target.value)} placeholder="ou collez une URL https://..." disabled={isDemo} />
        </div>

        <div>
          <label className="text-xs text-muted-foreground">Extrait</label>
          <Textarea value={excerpt} onChange={(e) => setExcerpt(e.target.value)} rows={2} placeholder="Résumé court" disabled={isDemo} />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs text-muted-foreground">Contenu (markdown : **gras**, *italique*, __souligné__, ~~barré~~, [lien](url), ```code```)</label>
            <button type="button" onClick={() => setShowPreview((s) => !s)} className="text-xs text-primary flex items-center gap-1">
              <Eye size={12} />{showPreview ? "Édition" : "Aperçu"}
            </button>
          </div>
          {showPreview ? (
            <div
              className="min-h-[200px] rounded-md border border-border bg-background p-3 text-sm break-words"
              dangerouslySetInnerHTML={{ __html: markdownUser(content) }}
            />
          ) : (
            <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={14} disabled={isDemo} />
          )}
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} disabled={isDemo} />
          Publier (visible publiquement)
        </label>

        <Button onClick={save} disabled={saving || isDemo} className="w-full">
          <Save size={16} className="mr-2" />{saving ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>

      <MediaLibraryPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        accept="image"
        multiple={false}
        max={1}
        onSelect={handleLibrarySelect}
      />
    </div>
  );
};

export default AdminBlogPostEditor;
