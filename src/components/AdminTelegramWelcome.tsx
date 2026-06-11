import { useState, useEffect, useRef } from "react";
import { Plus, Trash2, RefreshCw, Save, Image, MessageSquare, ExternalLink, AppWindow, Upload, X, Code, ShieldCheck, Users, UserCheck, ArrowUp, ArrowDown, Rows3, Star, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface WelcomeButton {
  text: string;
  url: string;
  type: "link" | "miniapp" | "invite" | "bot";
  row: number;
  /** Pour le type "invite": liste des chat_id (canal/groupe) pour lesquels une invitation éphémère unique sera générée. */
  invite_chat_ids?: number[];
  /** Pour le type "bot": quel bot démarrer (principal ou de secours). */
  bot_kind?: "main" | "backup";
}

interface SubscriptionTarget {
  chat_id: string;
  title: string;
  username?: string | null;
  invite_url?: string;
  button_label: string;
  row: number;
  sort_order: number;
}

interface SubscriptionBotTarget {
  kind: "main" | "backup";
  button_label: string;
  row: number;
  sort_order: number;
}

interface WelcomeConfig {
  image_url: string;
  message_text: string;
  buttons: WelcomeButton[];
  captcha_enabled: boolean;
  captcha_message: string;
  subscription_enabled: boolean;
  subscription_chat_id: string;
  subscription_chat_title: string;
  subscription_invite_text: string;
  subscription_join_button: string;
  subscription_verify_button: string;
  subscription_failed_message: string;
  subscription_success_message: string;
  subscription_image_url: string;
  subscription_targets: SubscriptionTarget[];
  subscription_require_all: boolean;
  subscription_bot_targets: SubscriptionBotTarget[];
  subscription_buttons: WelcomeButton[];
  backup_captcha_enabled: boolean;
  backup_welcome_enabled: boolean;
  backup_subscription_enabled: boolean;
  main_subscription_enabled: boolean;
}

interface AdminGroup {
  chat_id: number;
  chat_type: string;
  title: string | null;
  username: string | null;
}

const TEMPLATE_TAGS = [
  { tag: "{first_name}", label: "Prénom", desc: "Prénom de l'utilisateur" },
  { tag: "{last_name}", label: "Nom", desc: "Nom de l'utilisateur" },
  { tag: "{username}", label: "Username", desc: "@username Telegram" },
  { tag: "{user_id}", label: "ID", desc: "ID numérique Telegram" },
  { tag: "{language}", label: "Langue", desc: "Code langue (fr, en...)" },
];

const CAPTCHA_TAGS = [
  { tag: "{captcha}", label: "Code Captcha", desc: "Sera remplacé par le code à entrer" },
  { tag: "{first_name}", label: "Prénom", desc: "Prénom de l'utilisateur" },
  { tag: "{username}", label: "Username", desc: "@username Telegram" },
];

const AdminTelegramWelcome = ({ onShowTelegramUsers }: { onShowTelegramUsers?: () => void;}) => {
  const [config, setConfig] = useState<WelcomeConfig>({
    image_url: "",
    message_text: "Bienvenue ! 👋",
    buttons: [],
    captcha_enabled: false,
    captcha_message: "Veuillez entrer le code affiché dans l'image : {captcha}",
    subscription_enabled: false,
    subscription_chat_id: "",
    subscription_chat_title: "",
    subscription_invite_text: "Pour continuer, merci de rejoindre notre canal officiel puis de cliquer sur \"Vérifier l'abonnement\".",
    subscription_join_button: "📢 Rejoindre",
    subscription_verify_button: "✅ Vérifier l'abonnement",
    subscription_failed_message: "❌ Vous n'avez pas encore rejoint le canal. Merci de cliquer sur \"Rejoindre\" puis de réessayer.",
    subscription_success_message: "✅ Parfait ! Vous avez bien rejoint tous les canaux et bots requis. Bienvenue !",
    subscription_image_url: "",
    backup_captcha_enabled: true,
    backup_welcome_enabled: true,
    backup_subscription_enabled: true,
    main_subscription_enabled: true,
    subscription_targets: [],
    subscription_require_all: true,
    subscription_bot_targets: [],
    subscription_buttons: [],
  });
  const [adminGroups, setAdminGroups] = useState<AdminGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [subImageFile, setSubImageFile] = useState<File | null>(null);
  const [subImagePreview, setSubImagePreview] = useState<string>("");
  const subFileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const captchaTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [hasBackupToken, setHasBackupToken] = useState(false);
  const [backupEnabled, setBackupEnabled] = useState(false);
  const [backupToggling, setBackupToggling] = useState(false);

  const sessionToken = localStorage.getItem("plugs_market_token");

  useEffect(() => {
    loadWelcome();
    loadAdminGroups();
    loadBackupStatus();
  }, []);

  const loadBackupStatus = async () => {
    try {
      const { data } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "get_config", session_token: sessionToken },
      });
      if (data?.config) {
        setHasBackupToken(!!data.config.backup_bot_token_masked);
        setBackupEnabled(!!data.config.backup_bot_enabled);
      }
    } catch {}
  };

  const handleToggleBackup = async (next: boolean) => {
    setBackupToggling(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "set_backup_enabled", session_token: sessionToken, enabled: next },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Erreur");
        return;
      }
      setBackupEnabled(next);
      toast.success(next ? "Réception du bot de secours activée" : "Réception du bot de secours désactivée");
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setBackupToggling(false);
    }
  };

  const loadAdminGroups = async () => {
    setLoadingGroups(true);
    try {
      const { data } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "list_admin_groups", session_token: sessionToken },
      });
      if (data?.groups) setAdminGroups(data.groups);
    } catch {
      // ignore
    } finally {
      setLoadingGroups(false);
    }
  };

  const hydrateFromWelcome = (welcome: any) => {
    setConfig({
      image_url: welcome.image_url || "",
      message_text: welcome.message_text || "Bienvenue ! 👋",
      buttons: ((welcome.buttons as any[]) || []).map((b: any, i: number) => ({
        text: b.text || "",
        url: b.url || "",
        type: b.type === "miniapp" ? "miniapp" : b.type === "invite" ? "invite" : "link",
        row: typeof b.row === "number" ? b.row : i,
        invite_chat_ids: Array.isArray(b.invite_chat_ids)
          ? b.invite_chat_ids.map((x: any) => Number(x)).filter((x: number) => Number.isFinite(x))
          : [],
      })),
      captcha_enabled: welcome.captcha_enabled || false,
      captcha_message: welcome.captcha_message || "Veuillez entrer le code affiché dans l'image : {captcha}",
      subscription_enabled: welcome.subscription_enabled || false,
      subscription_chat_id: welcome.subscription_chat_id ? String(welcome.subscription_chat_id) : "",
      subscription_chat_title: welcome.subscription_chat_title || "",
      subscription_invite_text: welcome.subscription_invite_text || "Pour continuer, merci de rejoindre notre canal officiel puis de cliquer sur \"Vérifier l'abonnement\".",
      subscription_join_button: welcome.subscription_join_button || "📢 Rejoindre",
      subscription_verify_button: welcome.subscription_verify_button || "✅ Vérifier l'abonnement",
      subscription_failed_message: welcome.subscription_failed_message || "❌ Vous n'avez pas encore rejoint le canal. Merci de cliquer sur \"Rejoindre\" puis de réessayer.",
      subscription_success_message: (welcome as any).subscription_success_message || "✅ Parfait ! Vous avez bien rejoint tous les canaux et bots requis. Bienvenue !",
      subscription_image_url: welcome.subscription_image_url || "",
      backup_captcha_enabled: welcome.backup_captcha_enabled ?? true,
      backup_welcome_enabled: welcome.backup_welcome_enabled ?? true,
      backup_subscription_enabled: welcome.backup_subscription_enabled ?? true,
      main_subscription_enabled: welcome.main_subscription_enabled ?? true,
      subscription_targets: Array.isArray(welcome.subscription_targets)
        ? welcome.subscription_targets.map((t: any, i: number) => ({
            chat_id: String(t.chat_id ?? ""),
            title: t.title ?? "",
            username: t.username ?? null,
            invite_url: t.invite_url ?? "",
            button_label: t.button_label ?? "",
            row: typeof t.row === "number" ? t.row : i,
            sort_order: typeof t.sort_order === "number" ? t.sort_order : i,
          }))
        : [],
      subscription_require_all: welcome.subscription_require_all ?? true,
      subscription_bot_targets: Array.isArray(welcome.subscription_bot_targets)
        ? welcome.subscription_bot_targets.map((t: any, i: number) => ({
            kind: t.kind === "backup" ? "backup" : "main",
            button_label: t.button_label ?? "",
            row: typeof t.row === "number" ? t.row : i,
            sort_order: typeof t.sort_order === "number" ? t.sort_order : i,
          }))
        : [],
      subscription_buttons: Array.isArray((welcome as any).subscription_buttons)
        ? ((welcome as any).subscription_buttons as any[]).map((b: any, i: number) => ({
            text: b.text || "",
            url: b.url || "",
            type: b.type === "miniapp" ? "miniapp" : b.type === "invite" ? "invite" : b.type === "bot" ? "bot" : "link",
            row: typeof b.row === "number" ? b.row : i,
            invite_chat_ids: Array.isArray(b.invite_chat_ids)
              ? b.invite_chat_ids.map((x: any) => Number(x)).filter((x: number) => Number.isFinite(x))
              : [],
            bot_kind: b.bot_kind === "backup" ? "backup" : b.bot_kind === "main" ? "main" : undefined,
          }))
        : [],
    });
    if (welcome.image_url) {
      setImagePreview(welcome.image_url);
    }
    if (welcome.subscription_image_url) {
      setSubImagePreview(welcome.subscription_image_url);
    } else {
      setSubImagePreview("");
    }
  };

  const loadWelcome = async () => {
    setLoading(true);
    try {
      const { data } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "get_welcome", session_token: sessionToken },
      });
      if (data?.welcome) {
        hydrateFromWelcome(data.welcome);
      }
    } catch {
      // defaults
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const filteredButtons = config.buttons.filter((b) => {
        if (!b.text.trim()) return false;
        if (b.type === "invite") return (b.invite_chat_ids?.length || 0) > 0;
        return !!b.url.trim();
      });
      const filteredSubscriptionButtons = config.subscription_buttons.filter((b) => {
        if (!b.text.trim()) return false;
        if (b.type === "invite") return (b.invite_chat_ids?.length || 0) > 0;
        if (b.type === "bot") return b.bot_kind === "main" || b.bot_kind === "backup";
        return !!b.url.trim();
      });
      // Derive subscription_bot_targets from "bot" type subscription buttons so
      // the membership gate still knows which bots the user must start.
      const derivedBotTargets = filteredSubscriptionButtons
        .filter((b) => b.type === "bot" && (b.bot_kind === "main" || b.bot_kind === "backup"))
        .map((b, i) => ({
          kind: b.bot_kind as "main" | "backup",
          button_label: b.text,
          row: typeof b.row === "number" ? b.row : i,
          sort_order: i,
        }));
      // De-duplicate by kind (only one main + one backup are meaningful).
      const seenKinds = new Set<string>();
      const finalBotTargets = derivedBotTargets.filter((t) => {
        if (seenKinds.has(t.kind)) return false;
        seenKinds.add(t.kind);
        return true;
      });

      if (imageFile || subImageFile) {
        const formData = new FormData();
        formData.append("action", "save_welcome");
        formData.append("session_token", sessionToken || "");
        formData.append("message_text", config.message_text);
        formData.append("buttons", JSON.stringify(filteredButtons));
        // Welcome image: new file > preserve URL > explicit removal
        if (imageFile) {
          formData.append("image_file", imageFile);
        } else if (config.image_url) {
          formData.append("image_url", config.image_url);
        } else if (!imagePreview) {
          formData.append("remove_image", "true");
        }
        // Subscription image: new file > preserve URL > explicit removal
        if (subImageFile) {
          formData.append("subscription_image_file", subImageFile);
        } else if (config.subscription_image_url) {
          formData.append("subscription_image_url", config.subscription_image_url);
        } else if (!subImagePreview) {
          formData.append("remove_subscription_image", "true");
        }
        formData.append("captcha_enabled", String(config.captcha_enabled));
        formData.append("captcha_message", config.captcha_message);
        formData.append("subscription_enabled", String(config.subscription_enabled));
        formData.append("subscription_chat_id", config.subscription_chat_id);
        formData.append("subscription_chat_title", config.subscription_chat_title);
        formData.append("subscription_invite_text", config.subscription_invite_text);
        formData.append("subscription_join_button", config.subscription_join_button);
        formData.append("subscription_verify_button", config.subscription_verify_button);
        formData.append("subscription_failed_message", config.subscription_failed_message);
        formData.append("subscription_success_message", config.subscription_success_message);
        formData.append("backup_captcha_enabled", String(config.backup_captcha_enabled));
        formData.append("backup_welcome_enabled", String(config.backup_welcome_enabled));
        formData.append("backup_subscription_enabled", String(config.backup_subscription_enabled));
        formData.append("main_subscription_enabled", String(config.main_subscription_enabled));
        formData.append("subscription_targets", JSON.stringify(config.subscription_targets));
        formData.append("subscription_require_all", "true");
        formData.append("subscription_bot_targets", JSON.stringify(config.subscription_bot_targets));
        formData.append("subscription_buttons", JSON.stringify(filteredSubscriptionButtons));

        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-telegram`,
          {
            method: "POST",
            headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
            body: formData,
          }
        );
        const data = await res.json();
        if (!res.ok || data?.error) {
          toast.error(data?.error || "Erreur lors de la sauvegarde");
          return;
        }
        if (data.image_url) {
          setConfig((prev) => ({ ...prev, image_url: data.image_url }));
          setImagePreview(data.image_url);
          setImageFile(null);
        }
        if (data.subscription_image_url !== undefined) {
          setConfig((prev) => ({ ...prev, subscription_image_url: data.subscription_image_url || "" }));
          setSubImagePreview(data.subscription_image_url || "");
          setSubImageFile(null);
        }
        if (data.welcome) hydrateFromWelcome(data.welcome);
      } else {
        const { data, error } = await supabase.functions.invoke("admin-telegram", {
          body: {
            action: "save_welcome",
            session_token: sessionToken,
            image_url: config.image_url || null,
            message_text: config.message_text,
            buttons: filteredButtons,
            remove_image: !config.image_url && !imagePreview ? true : undefined,
            captcha_enabled: config.captcha_enabled,
            captcha_message: config.captcha_message,
            subscription_enabled: config.subscription_enabled,
            subscription_chat_id: config.subscription_chat_id || null,
            subscription_chat_title: config.subscription_chat_title || null,
            subscription_invite_text: config.subscription_invite_text,
            subscription_join_button: config.subscription_join_button,
            subscription_verify_button: config.subscription_verify_button,
            subscription_failed_message: config.subscription_failed_message,
            subscription_success_message: config.subscription_success_message,
            subscription_image_url: config.subscription_image_url || null,
            remove_subscription_image: !config.subscription_image_url && !subImagePreview ? true : undefined,
            backup_captcha_enabled: config.backup_captcha_enabled,
            backup_welcome_enabled: config.backup_welcome_enabled,
            backup_subscription_enabled: config.backup_subscription_enabled,
            main_subscription_enabled: config.main_subscription_enabled,
            subscription_targets: config.subscription_targets,
            subscription_require_all: true,
            subscription_bot_targets: config.subscription_bot_targets,
            subscription_buttons: filteredSubscriptionButtons,
          },
        });
        if (error || data?.error) {
          toast.error(data?.error || "Erreur lors de la sauvegarde");
          return;
        }
        if (data?.welcome) hydrateFromWelcome(data.welcome);
      }
      toast.success("Message d'accueil sauvegardé !");
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setSaving(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Veuillez sélectionner une image");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("L'image ne doit pas dépasser 5 Mo");
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const removeImage = () => {
    setImageFile(null);
    setImagePreview("");
    setConfig((prev) => ({ ...prev, image_url: "" }));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Veuillez sélectionner une image");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("L'image ne doit pas dépasser 5 Mo");
      return;
    }
    setSubImageFile(file);
    setSubImagePreview(URL.createObjectURL(file));
  };

  const removeSubImage = () => {
    setSubImageFile(null);
    setSubImagePreview("");
    setConfig((prev) => ({ ...prev, subscription_image_url: "" }));
    if (subFileInputRef.current) subFileInputRef.current.value = "";
  };

  const insertTag = (tag: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setConfig((prev) => ({ ...prev, message_text: prev.message_text + tag }));
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = config.message_text;
    const newText = text.substring(0, start) + tag + text.substring(end);
    setConfig((prev) => ({ ...prev, message_text: newText }));
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + tag.length, start + tag.length);
    }, 0);
  };

  const insertCaptchaTag = (tag: string) => {
    const textarea = captchaTextareaRef.current;
    if (!textarea) {
      setConfig((prev) => ({ ...prev, captcha_message: prev.captcha_message + tag }));
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = config.captcha_message;
    const newText = text.substring(0, start) + tag + text.substring(end);
    setConfig((prev) => ({ ...prev, captcha_message: newText }));
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + tag.length, start + tag.length);
    }, 0);
  };

  const addButton = () => {
    if (config.buttons.length >= 6) {
      toast.error("Maximum 6 boutons");
      return;
    }
    setConfig((prev) => {
      const nextRow = prev.buttons.length === 0 ? 0 : Math.max(...prev.buttons.map((b) => b.row)) + 1;
      return {
        ...prev,
        buttons: [...prev.buttons, { text: "", url: "", type: "link", row: nextRow, invite_chat_ids: [] }],
      };
    });
  };

  const updateButton = (index: number, field: keyof WelcomeButton, value: string | number | number[]) => {
    setConfig((prev) => ({
      ...prev,
      buttons: prev.buttons.map((b, i) => (i === index ? { ...b, [field]: value } as WelcomeButton : b)),
    }));
  };

  const toggleInviteChat = (index: number, chatId: number) => {
    setConfig((prev) => ({
      ...prev,
      buttons: prev.buttons.map((b, i) => {
        if (i !== index) return b;
        const current = Array.isArray(b.invite_chat_ids) ? b.invite_chat_ids : [];
        const next = current.includes(chatId)
          ? current.filter((x) => x !== chatId)
          : [...current, chatId];
        return { ...b, invite_chat_ids: next };
      }),
    }));
  };

  const removeButton = (index: number) => {
    setConfig((prev) => ({
      ...prev,
      buttons: prev.buttons.filter((_, i) => i !== index),
    }));
  };

  const moveButton = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= config.buttons.length) return;
    setConfig((prev) => {
      const updated = [...prev.buttons];
      [updated[index], updated[target]] = [updated[target], updated[index]];
      return { ...prev, buttons: updated };
    });
  };

  // --- Subscription buttons helpers (same shape as welcome buttons) ---
  const addSubButton = () => {
    if (config.subscription_buttons.length >= 6) { toast.error("Maximum 6 boutons"); return; }
    setConfig((prev) => {
      const nextRow = prev.subscription_buttons.length === 0 ? 0 : Math.max(...prev.subscription_buttons.map((b) => b.row)) + 1;
      return { ...prev, subscription_buttons: [...prev.subscription_buttons, { text: "", url: "", type: "link", row: nextRow, invite_chat_ids: [] }] };
    });
  };
  const updateSubButton = (index: number, field: keyof WelcomeButton, value: string | number | number[]) => {
    setConfig((prev) => ({ ...prev, subscription_buttons: prev.subscription_buttons.map((b, i) => (i === index ? { ...b, [field]: value } as WelcomeButton : b)) }));
  };
  const toggleSubInviteChat = (index: number, chatId: number) => {
    setConfig((prev) => ({
      ...prev,
      subscription_buttons: prev.subscription_buttons.map((b, i) => {
        if (i !== index) return b;
        const current = Array.isArray(b.invite_chat_ids) ? b.invite_chat_ids : [];
        const next = current.includes(chatId) ? current.filter((x) => x !== chatId) : [...current, chatId];
        return { ...b, invite_chat_ids: next };
      }),
    }));
  };
  const removeSubButton = (index: number) => {
    setConfig((prev) => ({ ...prev, subscription_buttons: prev.subscription_buttons.filter((_, i) => i !== index) }));
  };
  const moveSubButton = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= config.subscription_buttons.length) return;
    setConfig((prev) => {
      const updated = [...prev.subscription_buttons];
      [updated[index], updated[target]] = [updated[target], updated[index]];
      return { ...prev, subscription_buttons: updated };
    });
  };
  const getSubRowOptions = (currentIndex: number): number[] => {
    const rows = new Set<number>();
    config.subscription_buttons.forEach((b, i) => { if (i !== currentIndex) rows.add(b.row); });
    const current = config.subscription_buttons[currentIndex]?.row ?? 0;
    rows.add(current);
    const maxRow = Math.max(...Array.from(rows), -1);
    rows.add(maxRow + 1);
    return Array.from(rows).sort((a, b) => a - b);
  };

  const getRowOptions = (currentIndex: number): number[] => {
    const rowsInUse = Array.from(new Set(config.buttons.map((b) => b.row))).sort((a, b) => a - b);
    const max = rowsInUse.length > 0 ? Math.max(...rowsInUse) : -1;
    const opts = new Set<number>(rowsInUse);
    opts.add(max + 1);
    opts.add(config.buttons[currentIndex].row);
    return Array.from(opts).sort((a, b) => a - b);
  };

  if (loading) {
    return (
      <Card className="bg-card card-neon-border">
        <CardContent className="py-8 text-center text-muted-foreground">
          <RefreshCw size={20} className="animate-spin mx-auto mb-2" />
          Chargement...
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Welcome Message Card */}
      <Card className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <MessageSquare size={18} className="text-primary" />
            Message d'accueil (/start)
          </CardTitle>
          <CardDescription>
            Personnalisez le message envoyé quand un utilisateur démarre le bot
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Image Upload */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Image size={14} />
              Image d'accueil
            </Label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelect}
              className="hidden"
            />
            {imagePreview ? (
              <div className="relative rounded-lg overflow-hidden border border-border">
                <img src={imagePreview} alt="Aperçu" className="w-full max-h-40 object-cover" />
                
                  <button
                    onClick={removeImage}
                    className="absolute top-2 right-2 bg-background/80 backdrop-blur-sm rounded-full p-1.5 text-destructive hover:bg-background transition-colors"
                  >
                    <X size={14} />
                  </button>
                
              </div>
            ) : !false ? (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full border-2 border-dashed border-border rounded-lg p-6 flex flex-col items-center gap-2 text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
              >
                <Upload size={24} />
                <span className="text-xs font-medium">Cliquer pour uploader une image</span>
                <span className="text-xs opacity-60">JPG, PNG, WEBP • Max 5 Mo</span>
              </button>
            ) : (
              <p className="text-xs text-muted-foreground">Aucune image configurée</p>
            )}
            {!false && imagePreview && (
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} className="w-full text-xs">
                <Upload size={12} />
                Changer l'image
              </Button>
            )}
          </div>

          {/* Message with template tags */}
          <div className="space-y-2">
            <Label htmlFor="welcome-message" className="flex items-center gap-2">
              <MessageSquare size={14} />
              Message texte
            </Label>
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Code size={12} />
                <span>Balises dynamiques :</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_TAGS.map((t) => (
                  <button
                    key={t.tag}
                    onClick={() => insertTag(t.tag)}
                    className="px-2 py-1 rounded-md bg-primary/10 text-primary text-xs font-mono hover:bg-primary/20 transition-colors"
                    title={t.desc}
                  >
                    {t.tag}
                  </button>
                ))}
              </div>
            </div>
            <Textarea
              id="welcome-message"
              ref={textareaRef}
              placeholder="Bienvenue {first_name} sur notre bot ! 👋"
              value={config.message_text}
              onChange={(e) => setConfig((prev) => ({ ...prev, message_text: e.target.value }))}
              className="text-sm min-h-[100px] font-mono"
             
            />
            <p className="text-xs text-muted-foreground">
              HTML : &lt;b&gt;gras&lt;/b&gt;, &lt;i&gt;italique&lt;/i&gt;, &lt;a href=""&gt;lien&lt;/a&gt;
            </p>
          </div>

          {/* Buttons */}
          <div className="space-y-3">
            <Label className="flex items-center gap-2">Boutons interactifs</Label>
            {config.buttons.length > 0 && (
              <p className="text-[10px] text-muted-foreground -mt-1">
                Mettez plusieurs boutons sur la <b>même ligne</b> pour les afficher côte à côte. Utilisez ↑/↓ pour réorganiser.
              </p>
            )}
            {config.buttons.map((btn, index) => {
              const rowOptions = getRowOptions(index);
              return (
                <div key={index} className="p-3 rounded-lg border border-border bg-background/50 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground font-medium shrink-0">#{index + 1}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <Rows3 size={12} className="text-muted-foreground" />
                      <Select
                        value={String(btn.row)}
                        onValueChange={(v) => updateButton(index, "row", Number(v))}
                      >
                        <SelectTrigger className="h-8 w-[110px] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {rowOptions.map((r) => (
                            <SelectItem key={r} value={String(r)} className="text-xs">
                              Ligne {r + 1}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0 ml-auto">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => moveButton(index, -1)}
                        disabled={index === 0}
                        className="h-8 w-8 p-0"
                        title="Monter"
                      >
                        <ArrowUp size={14} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => moveButton(index, 1)}
                        disabled={index === config.buttons.length - 1}
                        className="h-8 w-8 p-0"
                        title="Descendre"
                      >
                        <ArrowDown size={14} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeButton(index)}
                        className="text-destructive hover:bg-destructive/10 h-8 w-8 p-0"
                        title="Supprimer"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <Input placeholder="Texte du bouton" value={btn.text} onChange={(e) => updateButton(index, "text", e.target.value)} className="text-xs" />
                    <Select value={btn.type} onValueChange={(val) => updateButton(index, "type", val)}>
                      <SelectTrigger className="w-[140px] text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="link"><span className="flex items-center gap-1"><ExternalLink size={12} /> Lien</span></SelectItem>
                        <SelectItem value="miniapp"><span className="flex items-center gap-1"><AppWindow size={12} /> Mini App</span></SelectItem>
                        <SelectItem value="invite"><span className="flex items-center gap-1"><Ticket size={12} /> Invitations</span></SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {btn.type === "invite" ? (
                    <div className="space-y-1.5 rounded-md border border-dashed border-primary/30 bg-primary/5 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] text-muted-foreground leading-snug">
                          🎟️ À chaque clic, le bot crée une <b>invitation éphémère et unique</b> (usage unique, 24h) pour chaque canal/groupe sélectionné. Le bot doit être <b>administrateur</b> avec le droit d'inviter.
                        </p>
                        {loadingGroups && <RefreshCw size={12} className="animate-spin shrink-0 text-muted-foreground" />}
                      </div>
                      {adminGroups.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground italic">
                          Aucun canal/groupe admin détecté. Ajoutez le bot principal en tant qu'administrateur d'un canal ou groupe.
                        </p>
                      ) : (
                        <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                          {adminGroups.map((g) => {
                            const selected = (btn.invite_chat_ids || []).includes(g.chat_id);
                            return (
                              <label
                                key={g.chat_id}
                                className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-background/60 cursor-pointer"
                              >
                                <Checkbox
                                  checked={selected}
                                  onCheckedChange={() => toggleInviteChat(index, g.chat_id)}
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="text-xs font-medium truncate">{g.title || `#${g.chat_id}`}</div>
                                  <div className="text-[10px] text-muted-foreground truncate">
                                    {g.chat_type}{g.username ? ` · @${g.username}` : ""} · {g.chat_id}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                      {(btn.invite_chat_ids?.length || 0) > 0 && (
                        <p className="text-[10px] text-primary">
                          {btn.invite_chat_ids!.length} canal/groupe sélectionné{btn.invite_chat_ids!.length > 1 ? "s" : ""}
                        </p>
                      )}
                    </div>
                  ) : (
                    <Input
                      placeholder={btn.type === "miniapp" ? "https://t.me/bot/app" : "https://example.com"}
                      value={btn.url}
                      onChange={(e) => updateButton(index, "url", e.target.value)}
                      className="text-xs"
                    />
                  )}
                </div>
              );
            })}
            <p className="text-[10px] text-muted-foreground leading-relaxed">
              Slugs URL : <code>{"{home}"}</code>, <code>{"{cart}"}</code>, <code>{"{infos}"}</code>, <code>{"{chat}"}</code>, <code>{"{features}"}</code>
            </p>
            <Button variant="outline" size="sm" onClick={addButton} className="w-full" disabled={config.buttons.length >= 6}>
              <Plus size={14} />
              Ajouter un bouton
            </Button>
          </div>

          {/* Preview */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">Aperçu</Label>
            <div className="rounded-lg border border-border bg-[hsl(var(--muted))]/30 p-3 space-y-2">
              {imagePreview && (
                <div className="rounded overflow-hidden">
                  <img src={imagePreview} alt="" className="w-full max-h-32 object-cover" />
                </div>
              )}
              <p className="text-sm whitespace-pre-wrap">
                {(config.message_text || "Bienvenue ! 👋")
                  .replace(/\{first_name\}/g, "Jean")
                  .replace(/\{last_name\}/g, "Dupont")
                  .replace(/\{username\}/g, "@jean_dupont")
                  .replace(/\{user_id\}/g, "123456789")
                  .replace(/\{language\}/g, "fr")}
              </p>
              {config.buttons.filter((b) => b.text.trim()).length > 0 && (
                <div className="space-y-1 pt-1">
                  {(() => {
                    const valid = config.buttons.filter((b) => b.text.trim());
                    const rows = new Map<number, typeof valid>();
                    valid.forEach((b) => {
                      const arr = rows.get(b.row) || [];
                      arr.push(b);
                      rows.set(b.row, arr);
                    });
                    return Array.from(rows.keys()).sort((a, b) => a - b).map((rk) => (
                      <div key={rk} className="flex gap-1">
                        {rows.get(rk)!.map((btn, i) => (
                          <div key={i} className="flex-1 text-center py-1.5 rounded bg-primary/10 text-primary text-xs font-medium flex items-center justify-center gap-1">
                            {btn.type === "miniapp" ? <AppWindow size={12} /> : btn.type === "invite" ? <Ticket size={12} /> : <ExternalLink size={12} />}
                            {btn.text}
                          </div>
                        ))}
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* Save */}
          
            <Button onClick={handleSave} disabled={saving} className="w-full">
              {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
              Sauvegarder
            </Button>
          
        </CardContent>
      </Card>

      {/* Captcha Card */}
      <Card className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck size={18} className="text-primary" />
            Captcha de vérification
          </CardTitle>
          <CardDescription>
            Demandez aux utilisateurs de valider un captcha avant de recevoir le message d'accueil
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Toggle */}
          <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-background/50">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">Activer le captcha</Label>
              <p className="text-xs text-muted-foreground">
                Un code unique sera envoyé en image à chaque /start
              </p>
            </div>
            <Switch
              checked={config.captcha_enabled}
              onCheckedChange={(checked) =>
                setConfig((prev) => ({ ...prev, captcha_enabled: checked }))
              }
             
            />
          </div>

          {config.captcha_enabled && (
            <>
              {/* Captcha message */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <MessageSquare size={14} />
                  Message du captcha
                </Label>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Code size={12} />
                    <span>Balises disponibles :</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CAPTCHA_TAGS.map((t) => (
                      <button
                        key={t.tag}
                        onClick={() => insertCaptchaTag(t.tag)}
                        className="px-2 py-1 rounded-md bg-primary/10 text-primary text-xs font-mono hover:bg-primary/20 transition-colors"
                        title={t.desc}
                      >
                        {t.tag}
                      </button>
                    ))}
                  </div>
                </div>
                <Textarea
                  ref={captchaTextareaRef}
                  placeholder="Entrez le code affiché dans l'image pour continuer..."
                  value={config.captcha_message}
                  onChange={(e) => setConfig((prev) => ({ ...prev, captcha_message: e.target.value }))}
                  className="text-sm min-h-[80px] font-mono"
                 
                />
                <p className="text-xs text-muted-foreground">
                  ⚠️ La balise <code className="text-primary font-mono">{"{captcha}"}</code> affiche le code en format copiable (<code>&lt;code&gt;</code>) dans le message Telegram.
                </p>
              </div>

              {/* Captcha preview */}
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Aperçu du captcha</Label>
                <div className="rounded-lg border border-border bg-[hsl(var(--muted))]/30 p-3 space-y-2">
                  <div className="rounded overflow-hidden bg-muted flex items-center justify-center py-4">
                    <div className="px-6 py-3 bg-background/80 rounded border border-border font-mono text-lg tracking-[0.3em] font-bold text-foreground">
                      A7K9P
                    </div>
                  </div>
                  <p className="text-sm whitespace-pre-wrap">
                    {(config.captcha_message || "Entrez le code :")
                      .replace(/\{captcha\}/g, "A7K9P")
                      .replace(/\{first_name\}/g, "Jean")
                      .replace(/\{username\}/g, "@jean_dupont")}
                  </p>
                </div>
              </div>
            </>
          )}

          {/* Save */}
          
            <Button onClick={handleSave} disabled={saving} className="w-full">
              {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
              Sauvegarder
            </Button>
          
        </CardContent>
      </Card>

      {/* Subscription gate Card */}
      <Card className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <UserCheck size={18} className="text-primary" />
            Vérification d'abonnement
          </CardTitle>
          <CardDescription>
            Obligez les utilisateurs à rejoindre un canal/groupe avant de recevoir le message d'accueil
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Toggle */}
          <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-background/50">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">Activer la vérification</Label>
              <p className="text-xs text-muted-foreground">
                Le bot envoie un message d'invitation puis vérifie l'abonnement
              </p>
            </div>
            <Switch
              checked={config.subscription_enabled}
              onCheckedChange={(checked) =>
                setConfig((prev) => ({ ...prev, subscription_enabled: checked }))
              }
             
            />
          </div>

          {config.subscription_enabled && (
            <>
              {/* Bot scope toggles */}
              <div className="space-y-2 p-3 rounded-lg border border-border/60 bg-background/40">
                <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                  Activer la vérification sur :
                </Label>
                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="space-y-0.5">
                    <Label className="text-sm">🤖 Bot principal</Label>
                    <p className="text-xs text-muted-foreground">
                      {config.main_subscription_enabled
                        ? "Le bot principal exigera la vérification."
                        : "Le bot principal n'exigera PAS la vérification."}
                    </p>
                  </div>
                  <Switch
                    checked={config.main_subscription_enabled}
                    onCheckedChange={(checked) =>
                      setConfig((prev) => ({ ...prev, main_subscription_enabled: checked }))
                    }
                  />
                </div>
                <div className="flex items-center justify-between gap-3 py-1 border-t border-border/40 pt-2">
                  <div className="space-y-0.5">
                    <Label className="text-sm">🛟 Bot de secours</Label>
                    <p className="text-xs text-muted-foreground">
                      {hasBackupToken
                        ? config.backup_subscription_enabled
                          ? "Le bot de secours exigera la vérification."
                          : "Le bot de secours n'exigera PAS la vérification."
                        : "Aucun bot de secours configuré."}
                    </p>
                  </div>
                  <Switch
                    checked={config.backup_subscription_enabled}
                    disabled={!hasBackupToken}
                    onCheckedChange={(checked) =>
                      setConfig((prev) => ({ ...prev, backup_subscription_enabled: checked }))
                    }
                  />
                </div>
              </div>

              {/* Bots à démarrer (cibles supplémentaires) */}
              <div className="space-y-3 p-3 rounded-lg border border-border/60 bg-background/40">
                <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                  🤖 Bots à démarrer (cibles supplémentaires)
                </Label>
                <p className="text-xs text-muted-foreground">
                  Exigez que l'utilisateur ait déjà démarré l'autre bot (et passé son captcha) avant validation.
                </p>

                {config.subscription_bot_targets.length > 0 && (
                  <div className="space-y-2">
                    {config.subscription_bot_targets.map((b, idx) => {
                      const move = (dir: number) => {
                        const j = idx + dir;
                        if (j < 0 || j >= config.subscription_bot_targets.length) return;
                        const arr = [...config.subscription_bot_targets];
                        [arr[idx], arr[j]] = [arr[j], arr[idx]];
                        arr.forEach((x, i) => (x.sort_order = i));
                        setConfig((p) => ({ ...p, subscription_bot_targets: arr }));
                      };
                      const update = (patch: Partial<SubscriptionBotTarget>) => {
                        const arr = [...config.subscription_bot_targets];
                        arr[idx] = { ...arr[idx], ...patch };
                        setConfig((p) => ({ ...p, subscription_bot_targets: arr }));
                      };
                      const remove = () => {
                        const arr = config.subscription_bot_targets.filter((_, i) => i !== idx);
                        setConfig((p) => ({ ...p, subscription_bot_targets: arr }));
                      };
                      return (
                        <div key={idx} className="p-2 rounded-md border border-border/40 bg-background/40 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium">
                              {b.kind === "main" ? "🤖 Bot principal" : "🛟 Bot de secours"}
                            </span>
                            <div className="flex items-center gap-1">
                              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => move(-1)} disabled={idx === 0}>↑</Button>
                              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => move(1)} disabled={idx === config.subscription_bot_targets.length - 1}>↓</Button>
                              <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={remove}>✕</Button>
                            </div>
                          </div>
                          <Input
                            placeholder="Libellé du bouton (ex: 🤖 Démarrer le bot)"
                            value={b.button_label}
                            onChange={(e) => update({ button_label: e.target.value })}
                            className="text-sm"
                          />
                          <div className="flex items-center gap-2">
                            <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <Rows3 size={10} /> Ligne
                            </Label>
                            <Input
                              type="number"
                              min={0}
                              value={b.row ?? 0}
                              onChange={(e) => update({ row: Math.max(0, Number(e.target.value) || 0) })}
                              className="text-xs h-7 w-20"
                            />
                            <span className="text-[10px] text-muted-foreground">
                              Même numéro = même ligne
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <Select
                  value=""
                  onValueChange={(val) => {
                    if (config.subscription_bot_targets.some((t) => t.kind === val)) return;
                    const next = [
                      ...config.subscription_bot_targets,
                      {
                        kind: val as "main" | "backup",
                        button_label: "",
                        row: config.subscription_bot_targets.length,
                        sort_order: config.subscription_bot_targets.length,
                      },
                    ];
                    setConfig((p) => ({ ...p, subscription_bot_targets: next }));
                  }}
                >
                  <SelectTrigger className="text-sm">
                    <SelectValue placeholder="Ajouter un bot..." />
                  </SelectTrigger>
                  <SelectContent>
                    {!config.subscription_bot_targets.some((t) => t.kind === "main") && (
                      <SelectItem value="main">🤖 Bot principal</SelectItem>
                    )}
                    {hasBackupToken && !config.subscription_bot_targets.some((t) => t.kind === "backup") && (
                      <SelectItem value="backup">🛟 Bot de secours</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Label className="flex items-center gap-2">
                    <Users size={14} />
                    Canaux / Groupes à rejoindre
                  </Label>
                  <Button variant="ghost" size="sm" onClick={loadAdminGroups} className="text-xs h-7">
                    <RefreshCw size={12} /> Rafraîchir
                  </Button>
                </div>

                {loadingGroups && (
                  <p className="text-xs text-muted-foreground flex items-center gap-2">
                    <RefreshCw size={12} className="animate-spin" /> Chargement...
                  </p>
                )}

                {!loadingGroups && adminGroups.length === 0 && config.subscription_targets.length === 0 && (
                  <div className="p-3 rounded-md border border-dashed border-border text-xs text-muted-foreground">
                    Aucun canal/groupe trouvé où le bot est administrateur.
                    <br />Ajoutez le bot comme admin dans un canal/groupe puis rafraîchissez.
                  </div>
                )}

                <div className="p-2 rounded-md border border-border/50 bg-background/40">
                  <p className="text-[11px] text-muted-foreground">
                    La vérification exige toutes les cibles ajoutées : chaque canal/groupe rejoint et chaque bot démarré.
                  </p>
                </div>

                {/* Liste des cibles */}
                {config.subscription_targets.length > 0 && (
                  <div className="space-y-2">
                    {config.subscription_targets.map((t, idx) => {
                      const move = (dir: -1 | 1) => {
                        const j = idx + dir;
                        if (j < 0 || j >= config.subscription_targets.length) return;
                        const arr = [...config.subscription_targets];
                        [arr[idx], arr[j]] = [arr[j], arr[idx]];
                        arr.forEach((x, i) => (x.sort_order = i));
                        setConfig((p) => ({ ...p, subscription_targets: arr }));
                      };
                      const update = (patch: Partial<SubscriptionTarget>) => {
                        const arr = [...config.subscription_targets];
                        arr[idx] = { ...arr[idx], ...patch };
                        setConfig((p) => ({ ...p, subscription_targets: arr }));
                      };
                      const remove = () => {
                        const arr = config.subscription_targets.filter((_, i) => i !== idx);
                        arr.forEach((x, i) => (x.sort_order = i));
                        setConfig((p) => ({ ...p, subscription_targets: arr }));
                      };
                      return (
                        <div key={`${t.chat_id}-${idx}`} className="rounded-md border border-border bg-background/60 p-2 space-y-2">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary shrink-0">
                              #{idx + 1}
                            </span>
                            <span className="text-xs font-medium truncate flex-1">
                              {t.title || `Chat ${t.chat_id}`}
                            </span>
                            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => move(-1)} disabled={idx === 0}>
                              <ArrowUp size={12} />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => move(1)} disabled={idx === config.subscription_targets.length - 1}>
                              <ArrowDown size={12} />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={remove}>
                              <Trash2 size={12} />
                            </Button>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[10px] text-muted-foreground">Libellé du bouton</Label>
                            <Input
                              value={t.button_label}
                              onChange={(e) => update({ button_label: e.target.value })}
                              placeholder="📢 Rejoindre"
                              className="text-xs h-8"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[10px] text-muted-foreground">Lien du bouton</Label>
                            <Input
                              value={t.invite_url || ""}
                              onChange={(e) => update({ invite_url: e.target.value })}
                              placeholder="https://t.me/... ou lien d'invitation"
                              className="text-xs h-8"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <Rows3 size={10} /> Ligne
                            </Label>
                            <Input
                              type="number"
                              min={0}
                              value={t.row ?? 0}
                              onChange={(e) => update({ row: Math.max(0, Number(e.target.value) || 0) })}
                              className="text-xs h-7 w-20"
                            />
                            <span className="text-[10px] text-muted-foreground">
                              Même numéro = même ligne
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Ajouter un canal */}
                {adminGroups.length > 0 && (
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Ajouter un canal/groupe</Label>
                    <Select
                      value=""
                      onValueChange={(val) => {
                        if (!val) return;
                        if (config.subscription_targets.some((t) => t.chat_id === val)) {
                          toast.error("Ce canal est déjà ajouté");
                          return;
                        }
                        const g = adminGroups.find((x) => String(x.chat_id) === val);
                        const next = [
                          ...config.subscription_targets,
                          {
                            chat_id: val,
                            title: g?.title || g?.username || val,
                            username: g?.username || null,
                            invite_url: g?.username ? `https://t.me/${g.username}` : "",
                            button_label: "",
                            row: config.subscription_targets.length,
                            sort_order: config.subscription_targets.length,
                          } satisfies SubscriptionTarget,
                        ];
                        setConfig((p) => ({
                          ...p,
                          subscription_targets: next,
                          // Sync legacy single field for backward compatibility
                          subscription_chat_id: next[0].chat_id,
                          subscription_chat_title: next[0].title,
                        }));
                      }}
                    >
                      <SelectTrigger className="text-sm">
                        <SelectValue placeholder="Sélectionner un canal/groupe" />
                      </SelectTrigger>
                      <SelectContent>
                        {adminGroups
                          .filter((g) => !config.subscription_targets.some((t) => t.chat_id === String(g.chat_id)))
                          .map((g) => (
                            <SelectItem key={g.chat_id} value={String(g.chat_id)}>
                              <span className="flex items-center gap-2">
                                <span className="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                                  {g.chat_type}
                                </span>
                                {g.title || g.username || `#${g.chat_id}`}
                              </span>
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              {/* Boutons personnalisés du message de vérification (même système que l'accueil) */}
              <div className="space-y-3 p-3 rounded-lg border border-border/60 bg-background/40">
                <Label className="text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Ticket size={12} /> Boutons du message de vérification
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Si configuré, ces boutons remplacent l'affichage automatique des canaux/bots. Le bouton "Vérifier" est ajouté à la fin automatiquement.
                </p>
                {config.subscription_buttons.map((btn, index) => {
                  const rowOptions = getSubRowOptions(index);
                  return (
                    <div key={index} className="p-3 rounded-lg border border-border bg-background/50 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-muted-foreground font-medium shrink-0">#{index + 1}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <Rows3 size={12} className="text-muted-foreground" />
                          <Select value={String(btn.row)} onValueChange={(v) => updateSubButton(index, "row", Number(v))}>
                            <SelectTrigger className="h-8 w-[110px] text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {rowOptions.map((r) => (<SelectItem key={r} value={String(r)} className="text-xs">Ligne {r + 1}</SelectItem>))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0 ml-auto">
                          <Button variant="ghost" size="sm" onClick={() => moveSubButton(index, -1)} disabled={index === 0} className="h-8 w-8 p-0"><ArrowUp size={14} /></Button>
                          <Button variant="ghost" size="sm" onClick={() => moveSubButton(index, 1)} disabled={index === config.subscription_buttons.length - 1} className="h-8 w-8 p-0"><ArrowDown size={14} /></Button>
                          <Button variant="ghost" size="sm" onClick={() => removeSubButton(index)} className="text-destructive hover:bg-destructive/10 h-8 w-8 p-0"><Trash2 size={14} /></Button>
                        </div>
                      </div>
                      <div className="grid grid-cols-[1fr_auto] gap-2">
                        <Input placeholder="Texte du bouton" value={btn.text} onChange={(e) => updateSubButton(index, "text", e.target.value)} className="text-xs" />
                        <Select value={btn.type} onValueChange={(val) => updateSubButton(index, "type", val)}>
                          <SelectTrigger className="w-[140px] text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="link"><span className="flex items-center gap-1"><ExternalLink size={12} /> Lien</span></SelectItem>
                            <SelectItem value="miniapp"><span className="flex items-center gap-1"><AppWindow size={12} /> Mini App</span></SelectItem>
                            <SelectItem value="invite"><span className="flex items-center gap-1"><Ticket size={12} /> Invitations</span></SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {btn.type === "invite" ? (
                        <div className="space-y-1.5 rounded-md border border-dashed border-primary/30 bg-primary/5 p-2">
                          <p className="text-[10px] text-muted-foreground leading-snug">
                            🎟️ À chaque clic, le bot crée une <b>invitation éphémère et unique</b> (5 min) pour chaque canal/groupe sélectionné. Ouverture en mini-app Telegram.
                          </p>
                          {adminGroups.length === 0 ? (
                            <p className="text-[11px] text-muted-foreground italic">Aucun canal/groupe admin détecté.</p>
                          ) : (
                            <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                              {adminGroups.map((g) => {
                                const selected = (btn.invite_chat_ids || []).includes(g.chat_id);
                                return (
                                  <label key={g.chat_id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-background/60 cursor-pointer">
                                    <Checkbox checked={selected} onCheckedChange={() => toggleSubInviteChat(index, g.chat_id)} />
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs font-medium truncate">{g.title || `#${g.chat_id}`}</div>
                                      <div className="text-[10px] text-muted-foreground truncate">{g.chat_type}{g.username ? ` · @${g.username}` : ""} · {g.chat_id}</div>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                          {(btn.invite_chat_ids?.length || 0) > 0 && (
                            <p className="text-[10px] text-primary">{btn.invite_chat_ids!.length} canal/groupe sélectionné{btn.invite_chat_ids!.length > 1 ? "s" : ""}</p>
                          )}
                        </div>
                      ) : (
                        <Input placeholder={btn.type === "miniapp" ? "https://t.me/bot/app" : "https://example.com"} value={btn.url} onChange={(e) => updateSubButton(index, "url", e.target.value)} className="text-xs" />
                      )}
                    </div>
                  );
                })}
                <Button variant="outline" size="sm" onClick={addSubButton} className="w-full" disabled={config.subscription_buttons.length >= 6}>
                  <Plus size={14} /> Ajouter un bouton
                </Button>
              </div>

              {/* Invitation message */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <MessageSquare size={14} />
                  Message d'invitation
                </Label>
                <Textarea
                  value={config.subscription_invite_text}
                  onChange={(e) => setConfig((prev) => ({ ...prev, subscription_invite_text: e.target.value }))}
                  className="text-sm min-h-[80px] font-mono"
                 
                />
                <p className="text-xs text-muted-foreground">
                  Balises : {"{first_name}"}, {"{username}"} • HTML autorisé
                </p>
              </div>

              {/* Subscription Image Upload */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <Image size={14} />
                  Image du message de vérification
                </Label>
                <input
                  ref={subFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSubFileSelect}
                  className="hidden"
                />
                {subImagePreview ? (
                  <div className="relative rounded-lg overflow-hidden border border-border">
                    <img src={subImagePreview} alt="Aperçu" className="w-full max-h-40 object-cover" />
                    <button
                      onClick={removeSubImage}
                      className="absolute top-2 right-2 bg-background/80 backdrop-blur-sm rounded-full p-1.5 text-destructive hover:bg-background transition-colors"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => subFileInputRef.current?.click()}
                    className="w-full border-2 border-dashed border-border rounded-lg p-6 flex flex-col items-center gap-2 text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    <Upload size={24} />
                    <span className="text-xs font-medium">Cliquer pour uploader une image</span>
                    <span className="text-xs opacity-60">JPG, PNG, WEBP • Max 5 Mo</span>
                  </button>
                )}
                {subImagePreview && (
                  <Button variant="outline" size="sm" onClick={() => subFileInputRef.current?.click()} className="w-full text-xs">
                    <Upload size={12} />
                    Changer l'image
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">
                  Optionnel — affichée en haut du message de vérification (envoyé via sendPhoto).
                </p>
              </div>

              {/* Buttons labels */}
              <div className="space-y-1">
                <Label className="text-xs">Bouton "Vérifier"</Label>
                <Input
                  value={config.subscription_verify_button}
                  onChange={(e) => setConfig((prev) => ({ ...prev, subscription_verify_button: e.target.value }))}
                  className="text-xs"
                />
                <p className="text-xs text-muted-foreground">
                  Chaque canal/bot ajouté apparaît sur sa propre ligne (1 bouton par ligne) dans l'ordre configuré ci-dessus.
                </p>
              </div>

              {/* Failed message */}
              <div className="space-y-2">
                <Label className="text-xs">Message si non rejoint</Label>
                <Textarea
                  value={config.subscription_failed_message}
                  onChange={(e) => setConfig((prev) => ({ ...prev, subscription_failed_message: e.target.value }))}
                  className="text-xs min-h-[60px] font-mono"
                 
                />
              </div>

              {/* Success / confirmation message */}
              <div className="space-y-2">
                <Label className="text-xs">Message de confirmation après vérification réussie</Label>
                <Textarea
                  value={config.subscription_success_message}
                  onChange={(e) => setConfig((prev) => ({ ...prev, subscription_success_message: e.target.value }))}
                  className="text-xs min-h-[60px] font-mono"
                  placeholder="✅ Parfait ! Vous avez bien rejoint tous les canaux et bots requis."
                />
                <p className="text-[10px] text-muted-foreground">
                  Envoyé à l'utilisateur dès que la vérification réussit, avant le message de bienvenue. Si le message de bienvenue est désactivé pour ce bot, seul ce message sera envoyé. Laissez vide pour n'envoyer aucun message de confirmation.
                </p>
              </div>


              {/* Preview */}
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Aperçu</Label>
                <div className="rounded-lg border border-border bg-[hsl(var(--muted))]/30 p-3 space-y-2">
                  <p className="text-sm whitespace-pre-wrap">
                    {(config.subscription_invite_text || "Rejoignez notre canal !")
                      .replace(/\{first_name\}/g, "Jean")
                      .replace(/\{username\}/g, "@jean_dupont")}
                  </p>
                  <div className="space-y-1 pt-1">
                    {(() => {
                      const previewButtons = [
                        ...config.subscription_targets.map((t, i) => ({
                          key: `pc-${i}`,
                          row: t.row ?? i,
                          sort: t.sort_order ?? i,
                          label: t.button_label?.trim() || (t.title ? `📢 ${t.title}` : "📢 Rejoindre"),
                        })),
                        ...config.subscription_bot_targets.map((b, i) => ({
                          key: `pb-${i}`,
                          row: b.row ?? i,
                          sort: b.sort_order ?? i,
                          label: b.button_label?.trim() || (b.kind === "main" ? "🤖 Démarrer le bot principal" : "🛟 Démarrer le bot de secours"),
                        })),
                      ];
                      const rows = new Map<number, typeof previewButtons>();
                      previewButtons.forEach((btn) => rows.set(btn.row, [...(rows.get(btn.row) || []), btn]));
                      return Array.from(rows.keys()).sort((a, b) => a - b).map((row) => (
                        <div key={`row-${row}`} className="flex gap-1">
                          {rows.get(row)!.sort((a, b) => a.sort - b.sort).map((btn) => (
                            <div key={btn.key} className="flex-1 text-center py-1.5 rounded bg-primary/10 text-primary text-xs font-medium flex items-center justify-center gap-1">
                              <ExternalLink size={12} />
                              <span>{btn.label}</span>
                            </div>
                          ))}
                        </div>
                      ));
                    })()}
                    {config.subscription_targets.length === 0 && config.subscription_bot_targets.length === 0 && (
                      <div className="text-center py-1.5 rounded bg-muted/30 text-muted-foreground text-xs italic">
                        Aucun canal/bot configuré
                      </div>
                    )}
                    <div className="text-center py-1.5 rounded bg-primary/10 text-primary text-xs font-medium">
                      {config.subscription_verify_button}
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                ℹ️ Le message d'invitation est envoyé uniquement aux utilisateurs qui n'ont pas encore complété toutes les cibles. La vérification est refaite à chaque <code className="text-primary font-mono">/start</code>.
              </p>
            </>
          )}

          {/* Save */}
          
            <Button onClick={handleSave} disabled={saving} className="w-full">
              {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
              Sauvegarder
            </Button>
          
        </CardContent>
      </Card>

      {/* Backup bot reception toggle (en bas de page) */}
      {hasBackupToken && (
        <Card className="bg-card card-neon-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck size={18} className="text-primary" />
              Réception du bot de secours
            </CardTitle>
            <CardDescription>
              Active la réception des messages sur le bot de secours. Les mêmes messages d'accueil, captcha et règles d'abonnement s'appliqueront aux deux bots.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border/40 bg-background/40 p-3">
              <div className="space-y-0.5">
                <Label className="text-sm">Activer la réception</Label>
                <p className="text-xs text-muted-foreground">
                  {backupEnabled
                    ? "Le bot de secours répond également aux utilisateurs."
                    : "Le bot de secours est en attente (aucun webhook actif)."}
                </p>
              </div>
              <Switch
                checked={backupEnabled}
                onCheckedChange={handleToggleBackup}
                disabled={backupToggling}
              />
            </div>

            {backupEnabled && (
              <>
                <div className="flex items-center justify-between gap-4 rounded-lg border border-border/40 bg-background/40 p-3">
                  <div className="space-y-0.5">
                    <Label className="text-sm flex items-center gap-2">
                      <ShieldCheck size={14} /> Captcha sur le bot de secours
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {config.backup_captcha_enabled
                        ? "Le bot de secours envoie le captcha de vérification."
                        : "Le bot de secours n'envoie PAS le captcha (même s'il est activé pour le bot principal)."}
                    </p>
                  </div>
                  <Switch
                    checked={config.backup_captcha_enabled}
                    onCheckedChange={(checked) =>
                      setConfig((prev) => ({ ...prev, backup_captcha_enabled: checked }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 rounded-lg border border-border/40 bg-background/40 p-3">
                  <div className="space-y-0.5">
                    <Label className="text-sm flex items-center gap-2">
                      <MessageSquare size={14} /> Message d'accueil sur le bot de secours
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {config.backup_welcome_enabled
                        ? "Le bot de secours envoie le message d'accueil au /start."
                        : "Le bot de secours n'envoie PAS le message d'accueil au /start."}
                    </p>
                  </div>
                  <Switch
                    checked={config.backup_welcome_enabled}
                    onCheckedChange={(checked) =>
                      setConfig((prev) => ({ ...prev, backup_welcome_enabled: checked }))
                    }
                  />
                </div>

                <Button onClick={handleSave} disabled={saving} className="w-full">
                  {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
                  Sauvegarder
                </Button>

                <p className="text-xs text-muted-foreground">
                  ℹ️ Ces réglages s'appliquent uniquement au bot de secours. Le bot principal envoie toujours selon ses propres réglages ci-dessus.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      )}

    </div>
  );
};

export default AdminTelegramWelcome;
