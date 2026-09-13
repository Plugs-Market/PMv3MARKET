import { useState, useEffect, useRef } from "react";
import AdminRocketStats from "@/components/AdminRocketStats";
import { adminWebsiteInvoke, adminWebsiteUpload } from "@/lib/website/website-admin-client";
import { ArrowLeft, Globe, Save, RefreshCw, ImagePlus, X, Upload, Loader2, Link2, Plus, Trash2, GripVertical, FileText, Smartphone, LayoutGrid, List, Film, Palette, Layers, Sticker, FolderOpen, Home, Newspaper, Search, KeyRound, Rocket, Globe2 } from "lucide-react";
import AdminTheme from "@/components/AdminTheme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminFAQ from "@/components/AdminFAQ";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { scrollToPageTop } from "@/lib/scroll";
import { compressImage } from "@/lib/imageCompression";
import { prepareHeroBannerVideo } from "@/lib/videoTranscode";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import AdminHomePageConfig from "@/components/AdminHomePageConfig";
import AdminPageBuilder from "@/components/AdminPageBuilder";
import AdminSeo from "@/components/AdminSeo";
import AdminSubdomains from "@/components/AdminSubdomains";
import AdminLicence from "@/components/AdminLicence";


interface IconPreset {
  id: string;
  label: string;
  icon_url: string;
}

interface AdminWebsiteProps {
  onBack: () => void;
  onNavigate?: (tab: string) => void;
  onFullscreenEditor?: (active: boolean) => void;
}

type WebsiteSection = "home" | "site" | "social" | "faq" | "pwa" | "theme" | "home_page_config" | "page_builder" | "seo" | "licence" | "rocket" | "subdomains";

interface SocialLink {
  id?: string;
  title: string;
  url: string;
  description: string;
  icon_url: string;
  sort_order: number;
  is_new?: boolean;
}

const AdminWebsite = ({ onBack, onNavigate, onFullscreenEditor }: AdminWebsiteProps) => {
  const [activeSection, setActiveSection] = useState<WebsiteSection>("home");
  const [siteTitle, setSiteTitle] = useState("");
  const [siteSlogan, setSiteSlogan] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [bannerVideos, setBannerVideos] = useState<string[]>([]);
  const [pwaIconUrl, setPwaIconUrl] = useState("");
  const [defaultViewMode, setDefaultViewMode] = useState<"list" | "grid">("list");
  const [homeLayout, setHomeLayout] = useState<"catalog" | "home_page">("catalog");
  // PWA configurable fields
  const [pwaName, setPwaName] = useState("");
  const [pwaShortName, setPwaShortName] = useState("");
  const [pwaDescription, setPwaDescription] = useState("");
  const [pwaThemeColor, setPwaThemeColor] = useState("#09090b");
  const [pwaBackgroundColor, setPwaBackgroundColor] = useState("#09090b");
  const [pwaDisplay, setPwaDisplay] = useState<"standalone" | "fullscreen" | "minimal-ui" | "browser">("standalone");
  const [pwaOrientation, setPwaOrientation] = useState<"any" | "portrait" | "landscape" | "natural">("portrait");
  const [pwaCategoriesText, setPwaCategoriesText] = useState("");
  const [pwaIconMaskable, setPwaIconMaskable] = useState(true);
  const [pwaInstallPromptEnabled, setPwaInstallPromptEnabled] = useState(false);
  const [savingPwa, setSavingPwa] = useState(false);
  const [rocketEnabled, setRocketEnabled] = useState(false);
  const [rocketLabel, setRocketLabel] = useState("Rocket");
  const [rocketDescription, setRocketDescription] = useState("");
  const [rocketEdge, setRocketEdge] = useState("3");
  const [rocketMinBet, setRocketMinBet] = useState("1");
  const [rocketMaxBet, setRocketMaxBet] = useState("10000");
  const [rocketDefaultBet, setRocketDefaultBet] = useState("10");
  const [rocketMaxPayout, setRocketMaxPayout] = useState("50000");
  const [rocketBettingSeconds, setRocketBettingSeconds] = useState("8");
  const [rocketBotsEnabled, setRocketBotsEnabled] = useState(true);
  const [rocketBotsMin, setRocketBotsMin] = useState("5");
  const [rocketBotsMax, setRocketBotsMax] = useState("15");
  const [rocketBotsMinBet, setRocketBotsMinBet] = useState("1");
  const [rocketBotsMaxBet, setRocketBotsMaxBet] = useState("500");
  const [savingRocket, setSavingRocket] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [removingVideo, setRemovingVideo] = useState<string | null>(null);
  const [uploadingPwaIcon, setUploadingPwaIcon] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const pwaIconInputRef = useRef<HTMLInputElement>(null);
  const [pickerOpen, setPickerOpen] = useState<null | "banner" | "banner_video">(null);

  // Social links state
  const [socialLinks, setSocialLinks] = useState<SocialLink[]>([]);
  const [loadingSocial, setLoadingSocial] = useState(true);
  const [savingSocial, setSavingSocial] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState<string | null>(null);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const [editingIconId, setEditingIconId] = useState<string | null>(null);
  const [iconPresets, setIconPresets] = useState<IconPreset[]>([]);

  const sessionToken = localStorage.getItem("plugs_market_token");

  const updateSiteSettingsCache = (patch: Record<string, unknown>) => {
    try {
      const raw = localStorage.getItem("site_settings_cache");
      const cached = raw ? JSON.parse(raw) : {};
      localStorage.setItem("site_settings_cache", JSON.stringify({ ...cached, ...patch }));
      window.dispatchEvent(new Event("site-settings-cache-updated"));
      window.dispatchEvent(new Event("site-settings-saved"));
    } catch {
      void 0;
    }
  };

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "get_settings" },
      });
      if (!error && data?.success && data.settings) {
        const st = data.settings;
        setSiteTitle(st.site_title || "");
        setSiteSlogan(st.site_slogan || "");
        setBannerUrl(st.banner_url || "");
        setBannerVideos(Array.isArray(st.banner_videos) ? st.banner_videos : []);
        setPwaIconUrl(st.pwa_icon_url || "");
        setDefaultViewMode(st.default_view_mode || "list");
        setHomeLayout(st.home_layout === "home_page" ? "home_page" : "catalog");
        setPwaName(st.pwa_name || "");
        setPwaShortName(st.pwa_short_name || "");
        setPwaDescription(st.pwa_description || "");
        setPwaThemeColor(st.pwa_theme_color || "#09090b");
        setPwaBackgroundColor(st.pwa_background_color || "#09090b");
        setPwaDisplay(st.pwa_display || "standalone");
        setPwaOrientation(st.pwa_orientation || "portrait");
        setPwaCategoriesText(Array.isArray(st.pwa_categories) ? st.pwa_categories.join(", ") : "");
        setPwaIconMaskable(st.pwa_icon_maskable !== false);
        setPwaInstallPromptEnabled(st.pwa_install_prompt_enabled === true);
        setRocketEnabled(st.rocket_enabled === true);
        setRocketLabel(st.rocket_game_label || "Rocket");
        setRocketDescription(st.rocket_game_description || "");
        setRocketEdge(String(st.rocket_house_edge_percent ?? 3));
        setRocketMinBet(String(st.rocket_min_bet_points ?? 1));
        setRocketMaxBet(String(st.rocket_max_bet_points ?? 10000));
        setRocketDefaultBet(String(st.rocket_default_bet_points ?? 10));
        setRocketMaxPayout(String(st.rocket_max_payout_points ?? 50000));
        setRocketBettingSeconds(String(st.rocket_betting_seconds ?? 8));
        setRocketBotsEnabled(st.rocket_bots_enabled !== false);
        setRocketBotsMin(String(st.rocket_bots_min ?? 5));
        setRocketBotsMax(String(st.rocket_bots_max ?? 15));
        setRocketBotsMinBet(String(st.rocket_bots_min_bet_points ?? 1));
        setRocketBotsMaxBet(String(st.rocket_bots_max_bet_points ?? 500));
        updateSiteSettingsCache({
          site_title: st.site_title || "",
          site_slogan: st.site_slogan || "",
          banner_url: st.banner_url || null,
          default_view_mode: st.default_view_mode || "list",
          home_layout: st.home_layout === "home_page" ? "home_page" : "catalog",
          updated_at: st.updated_at,
        });
      }
    } catch {
      toast.error("Erreur de chargement");
    } finally {
      setLoading(false);
    }
  };

  const fetchSocialLinks = async () => {
    setLoadingSocial(true);
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "get_social_links" },
      });
      if (!error && data?.success) {
        setSocialLinks(data.links || []);
      }
    } catch {
      toast.error("Erreur de chargement");
    } finally {
      setLoadingSocial(false);
    }
  };

  const fetchIconPresets = async () => {
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "get_icon_presets" },
      });
      if (!error && data?.success) setIconPresets(data.presets || []);
    } catch {
      void 0;
    }
  };

  useEffect(() => {
    fetchSettings();
    fetchSocialLinks();
    fetchIconPresets();
  }, []);

  const handleUpload = async (rawFile: File) => {
    if (!sessionToken) { toast.error("Non authentifié"); return; }
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(rawFile.type)) { toast.error("Format non supporté (JPG, PNG, WebP)"); return; }
    if (rawFile.size > 5 * 1024 * 1024) { toast.error("Fichier trop volumineux (max 5 Mo)"); return; }

    setUploading(true);
    try {
      // Compression auto en WebP pour réduire l'egress CDN
      const file = await compressImage(rawFile, { maxDim: 1920, quality: 0.82 });
      const data = await adminWebsiteUpload({ action: "upload_banner", sessionToken, file: file });
      if (data.success && data.banner_url) {
        setBannerUrl(data.banner_url);
        updateSiteSettingsCache({ banner_url: data.banner_url, updated_at: data.updated_at || new Date().toISOString() });
        toast.success("Bannière uploadée !");
      }
      else toast.error(data.error || "Erreur d'upload");
    } catch { toast.error("Erreur réseau"); }
    finally { setUploading(false); }
  };

  const handleRemoveBanner = async () => {
    if (!sessionToken) return;
    setUploading(true);
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "remove_banner", session_token: sessionToken },
      });
      if (!error && data?.success) {
        setBannerUrl("");
        updateSiteSettingsCache({ banner_url: null, updated_at: data.updated_at || new Date().toISOString() });
        toast.success("Bannière supprimée");
      }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setUploading(false); }
  };

  const handleVideoUpload = async (rawFile: File) => {
    if (!sessionToken) { toast.error("Non authentifié"); return; }
    const allowed = ["video/mp4", "video/webm", "video/quicktime", "video/x-matroska"];
    const isOk = allowed.includes(rawFile.type) || /\.(mp4|webm|mov|mkv)$/i.test(rawFile.name);
    if (!isOk) { toast.error("Format non supporté (MP4, WebM, MOV)"); return; }
    if (rawFile.size > 200 * 1024 * 1024) { toast.error("Fichier source trop volumineux (max 200 Mo avant compression)"); return; }

    setUploadingVideo(true);
    const t = toast.loading("Compression vidéo en cours…");
    let file: File;
    try {
      file = await prepareHeroBannerVideo(rawFile);
      const ratio = file.size > 0 ? Math.round((1 - file.size / rawFile.size) * 100) : 0;
      toast.success(`Vidéo prête (${(file.size / 1024 / 1024).toFixed(1)} Mo${ratio > 0 ? `, -${ratio}%` : ""})`, { id: t });
    } catch {
      file = rawFile;
      toast.dismiss(t);
    }

    try {
      const data = await adminWebsiteUpload({ action: "upload_banner_video", sessionToken, file: file });
      if (data.success) {
        const nextVideos = data.banner_videos || [];
        setBannerVideos(nextVideos);
        updateSiteSettingsCache({ banner_videos: nextVideos, updated_at: data.updated_at || new Date().toISOString() });
        toast.success("Vidéo ajoutée !");
      } else toast.error(data.error || "Erreur d'upload");
    } catch { toast.error("Erreur réseau"); }
    finally { setUploadingVideo(false); }
  };

  const handlePickFromLibrary = async (items: MediaLibraryItem[]) => {
    if (!sessionToken || items.length === 0) return;
    const target = pickerOpen;
    if (target === "banner") {
      const img = items.find((i) => i.type === "image");
      if (!img) { toast.error("Aucune image sélectionnée"); return; }
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "set_banner_url", session_token: sessionToken, url: img.url },
      });
      if (!error && data?.success) {
        setBannerUrl(img.url);
        updateSiteSettingsCache({ banner_url: img.url, updated_at: data.updated_at });
        toast.success("Bannière mise à jour depuis la bibliothèque");
      } else toast.error(data?.error || "Erreur");
    } else if (target === "banner_video") {
      let last: string[] = bannerVideos;
      for (const it of items.filter((i) => i.type === "video")) {
        const { data, error } = await adminWebsiteInvoke({
          body: { action: "add_banner_video_url", session_token: sessionToken, url: it.url },
        });
        if (!error && data?.success) last = data.banner_videos || last;
      }
      setBannerVideos(last);
      updateSiteSettingsCache({ banner_videos: last, updated_at: new Date().toISOString() });
      toast.success("Vidéos ajoutées depuis la bibliothèque");
    }
  };



  const handleRemoveVideo = async (url: string) => {
    if (!sessionToken) return;
    setRemovingVideo(url);
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "remove_banner_video", session_token: sessionToken, video_url: url },
      });
      if (!error && data?.success) {
        const nextVideos = data.banner_videos || [];
        setBannerVideos(nextVideos);
        updateSiteSettingsCache({ banner_videos: nextVideos, updated_at: data.updated_at || new Date().toISOString() });
        toast.success("Vidéo supprimée");
      } else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setRemovingVideo(null); }
  };

  const handleSave = async () => {
    if (!sessionToken) { toast.error("Non authentifié"); return; }
    const requestedHomeLayout = homeLayout;
    setSaving(true);
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "update_settings", session_token: sessionToken, site_title: siteTitle, site_slogan: siteSlogan, banner_url: bannerUrl || null, default_view_mode: defaultViewMode, home_layout: requestedHomeLayout },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      const savedHomeLayout = data.settings?.home_layout === "home_page" ? "home_page" : "catalog";
      if (savedHomeLayout !== requestedHomeLayout) {
        setHomeLayout(savedHomeLayout);
        toast.error("La page d'accueil n'a pas été enregistrée");
        return;
      }
      setHomeLayout(savedHomeLayout);
      updateSiteSettingsCache({
        site_title: siteTitle,
        site_slogan: siteSlogan,
        banner_url: bannerUrl || null,
        default_view_mode: defaultViewMode,
        home_layout: savedHomeLayout,
        updated_at: data.settings?.updated_at || data.updated_at || new Date().toISOString(),
      });
      toast.success("Paramètres enregistrés");
    } catch { toast.error("Erreur réseau"); }
    finally { setSaving(false); }
  };

  const addSocialLink = () => {
    setSocialLinks(prev => [...prev, {
      title: "", url: "", description: "", icon_url: "",
      sort_order: prev.length, is_new: true,
      id: `new_${Date.now()}`
    }]);
  };

  const updateSocialLink = (index: number, field: keyof SocialLink, value: string) => {
    setSocialLinks(prev => prev.map((l, i) => i === index ? { ...l, [field]: value } : l));
  };

  const removeSocialLink = (index: number) => {
    setSocialLinks(prev => prev.filter((_, i) => i !== index));
  };

  const handleIconUpload = async (file: File, index: number) => {
    if (!sessionToken) { toast.error("Non authentifié"); return; }
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) { toast.error("Format non supporté"); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error("Max 2 Mo"); return; }

    const linkId = socialLinks[index]?.id || `temp_${index}`;
    setUploadingIcon(linkId);
    try {
      const data = await adminWebsiteUpload({ action: "upload_social_icon", sessionToken, file: file, label: socialLinks[index]?.title || "" });
      if (data.success && data.icon_url) {
        updateSocialLink(index, "icon_url", data.icon_url);
        toast.success("Icône uploadée et ajoutée aux préréglages");
        fetchIconPresets();
      } else toast.error(data.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setUploadingIcon(null); }
  };

  const saveSocialLinks = async () => {
    setSavingSocial(true);
    try {
      const linksToSave = socialLinks.map((l, i) => ({
        id: l.is_new ? undefined : l.id,
        title: l.title,
        url: l.url,
        description: l.description,
        icon_url: l.icon_url,
        sort_order: i,
      }));
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "save_social_links", session_token: sessionToken, links: linksToSave },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      toast.success("Liens sociaux enregistrés");
      fetchSocialLinks();
    } catch { toast.error("Erreur réseau"); }
    finally { setSavingSocial(false); }
  };

  const handlePwaIconUpload = async (file: File) => {
    if (!sessionToken) { toast.error("Non authentifié"); return; }
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) { toast.error("Format non supporté (JPG, PNG, WebP)"); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error("Max 2 Mo"); return; }

    setUploadingPwaIcon(true);
    try {
      const data = await adminWebsiteUpload({ action: "upload_pwa_icon", sessionToken, file: file });
      if (data.success && data.pwa_icon_url) { setPwaIconUrl(data.pwa_icon_url); toast.success("Icône application uploadée !"); }
      else toast.error(data.error || "Erreur d'upload");
    } catch { toast.error("Erreur réseau"); }
    finally { setUploadingPwaIcon(false); }
  };

  const handleRemovePwaIcon = async () => {
    if (!sessionToken) return;
    setUploadingPwaIcon(true);
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "remove_pwa_icon", session_token: sessionToken },
      });
      if (!error && data?.success) { setPwaIconUrl(""); toast.success("Icône supprimée"); }
      else toast.error(data?.error || "Erreur");
    } catch { toast.error("Erreur réseau"); }
    finally { setUploadingPwaIcon(false); }
  };

  const handleSavePwa = async () => {
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    if (!hexRe.test(pwaThemeColor)) { toast.error("Couleur thème invalide (format #rrggbb)"); return; }
    if (!hexRe.test(pwaBackgroundColor)) { toast.error("Couleur fond invalide (format #rrggbb)"); return; }

    setSavingPwa(true);
    try {
      const categories = pwaCategoriesText
        .split(",")
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 10);

      const { data, error } = await adminWebsiteInvoke({
        body: {
          action: "update_settings",
          session_token: sessionToken,
          pwa_name: pwaName || null,
          pwa_short_name: pwaShortName || null,
          pwa_description: pwaDescription || null,
          pwa_theme_color: pwaThemeColor,
          pwa_background_color: pwaBackgroundColor,
          pwa_display: pwaDisplay,
          pwa_orientation: pwaOrientation,
          pwa_categories: categories,
          pwa_icon_maskable: pwaIconMaskable,
          pwa_install_prompt_enabled: pwaInstallPromptEnabled,
        },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      updateSiteSettingsCache({
        pwa_name: pwaName || null,
        pwa_short_name: pwaShortName || null,
        pwa_description: pwaDescription || null,
        pwa_theme_color: pwaThemeColor,
        pwa_background_color: pwaBackgroundColor,
        pwa_display: pwaDisplay,
        pwa_orientation: pwaOrientation,
        pwa_categories: categories,
        pwa_icon_maskable: pwaIconMaskable,
        pwa_install_prompt_enabled: pwaInstallPromptEnabled,
        updated_at: data.updated_at || new Date().toISOString(),
      });
      toast.success("Configuration PWA enregistrée");
    } catch { toast.error("Erreur réseau"); }
    finally { setSavingPwa(false); }
  };

  const handleSaveRocket = async () => {
    if (!sessionToken) { toast.error("Non authentifié"); return; }
    const num = (v: string) => Number(String(v).replace(",", "."));
    const minBet = Math.max(1, Math.round(num(rocketMinBet)));
    const maxBet = Math.max(minBet, Math.round(num(rocketMaxBet)));
    const defaultBet = Math.min(maxBet, Math.max(minBet, Math.round(num(rocketDefaultBet))));
    const edge = num(rocketEdge);
    const maxPayout = Math.max(1, Math.round(num(rocketMaxPayout)));
    const betting = Math.round(num(rocketBettingSeconds));
    if (!(minBet > 0) || !(maxBet >= minBet)) { toast.error("Mises mini/maxi invalides"); return; }
    if (!(edge >= 0 && edge <= 50)) { toast.error("La marge doit être comprise entre 0 et 50 %"); return; }
    if (!(maxPayout > 0)) { toast.error("Gain maximum invalide"); return; }
    if (!(betting >= 3 && betting <= 60)) { toast.error("Durée des mises : entre 3 et 60 secondes"); return; }
    const botsMin = Math.max(0, Math.round(num(rocketBotsMin)));
    const botsMax = Math.max(botsMin, Math.round(num(rocketBotsMax)));
    const botsMinBet = Math.max(1, Math.round(num(rocketBotsMinBet)));
    const botsMaxBet = Math.max(botsMinBet, Math.round(num(rocketBotsMaxBet)));
    if (!(botsMinBet > 0) || !(botsMaxBet >= botsMinBet)) { toast.error("Mises bots mini/maxi invalides"); return; }
    if (!(botsMin >= 0 && botsMax <= 100)) { toast.error("Le nombre de bots doit être compris entre 0 et 100"); return; }
    const payload = {
      rocket_enabled: rocketEnabled,
      rocket_game_label: rocketLabel.trim() || "Rocket",
      rocket_game_description: rocketDescription.trim() || null,
      rocket_house_edge_percent: edge,
      rocket_min_bet_points: minBet,
      rocket_max_bet_points: maxBet,
      rocket_default_bet_points: defaultBet,
      rocket_max_payout_points: maxPayout,
      rocket_betting_seconds: betting,
      rocket_bots_enabled: rocketBotsEnabled,
      rocket_bots_min: botsMin,
      rocket_bots_max: botsMax,
      rocket_bots_min_bet_points: botsMinBet,
      rocket_bots_max_bet_points: botsMaxBet,
    };
    setSavingRocket(true);
    try {
      const { data, error } = await adminWebsiteInvoke({
        body: { action: "update_settings", session_token: sessionToken, ...payload },
      });
      if (error || !data?.success) { toast.error(data?.error || "Erreur"); return; }
      updateSiteSettingsCache({
        ...payload,
        updated_at: data.settings?.updated_at || data.updated_at || new Date().toISOString(),
      });
      toast.success("Mini-jeu enregistré");
    } catch { toast.error("Erreur réseau"); }
    finally { setSavingRocket(false); }
  };

  const goToSection = (section: WebsiteSection) => {
    setActiveSection(section);
    scrollToPageTop();
  };

  const websiteWidgets: WidgetItem[] = [
    { id: "site", label: "Site", description: "Titre, slogan et bannière", icon: Globe, onClick: () => goToSection("site") },
    { id: "theme", label: "Thème & couleurs", description: "Personnaliser les couleurs du site", icon: Palette, onClick: () => goToSection("theme") },
    { id: "social", label: "Liens sociaux", description: "Gérer les liens et icônes", icon: Link2, onClick: () => goToSection("social") },
    { id: "pwa", label: "Application", description: "Icône raccourci écran d'accueil", icon: Smartphone, onClick: () => goToSection("pwa") },
    { id: "page_builder", label: "Page Builder", description: "Créer et modifier les pages du site", icon: Layers, onClick: () => goToSection("page_builder") },
    { id: "rocket", label: "Mini-jeu Rocket", description: "Jeu externe accessible depuis le profil", icon: Rocket, onClick: () => goToSection("rocket") },
    { id: "subdomains", label: "Sous-domaines", description: "Adresses dédiées (vip.mondomaine.fr)", icon: Globe2, onClick: () => goToSection("subdomains") },
    { id: "seo", label: "SEO & Visibilité", description: "Référencement, robots et mode discret", icon: Search, onClick: () => goToSection("seo") },
    { id: "licence", label: "My Licence", description: "Webhook et clés d'API de l'installation", icon: KeyRound, onClick: () => goToSection("licence") },
    { id: "faq", label: "Infos & FAQ", description: "Questions fréquentes", icon: FileText, onClick: () => goToSection("faq") },
    { id: "stickers", label: "Stickers & Emojis", description: "Packs stickers et emojis personnalisés", icon: Sticker, onClick: () => onNavigate?.("stickers") },
  ];

  if (activeSection === "home") {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Globe className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Website</h2>
        </div>
        <DraggableWidgetGrid items={websiteWidgets} storageKey="admin_website_order" />
      </div>
    );
  }

  if (activeSection === "seo") {
    return <AdminSeo onBack={() => goToSection("home")} />;
  }

  if (activeSection === "subdomains") {
    return <AdminSubdomains onBack={() => goToSection("home")} />;
  }

  if (activeSection === "licence") {
    return <AdminLicence onBack={() => goToSection("home")} />;
  }



  if (activeSection === "page_builder") {
    return <AdminPageBuilder onBack={() => goToSection("home")} onEditorActive={onFullscreenEditor} />;
  }

  if (activeSection === "home_page_config") {
    return <AdminHomePageConfig onBack={() => goToSection("site")} />;
  }

  const goBackToHome = () => goToSection("home");

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={goBackToHome} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Globe className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">
          {activeSection === "site" && "Site"}
          {activeSection === "theme" && "Thème & couleurs"}
          {activeSection === "social" && "Liens sociaux"}
          {activeSection === "pwa" && "Application"}
          {activeSection === "faq" && "Infos & FAQ"}
          {activeSection === "rocket" && "Mini-jeu Rocket"}
        </h2>
        {activeSection === "site" && (
          <Button variant="ghost" size="icon" onClick={() => { fetchSettings(); }} className="ml-auto shrink-0">
            <RefreshCw size={18} />
          </Button>
        )}
      </div>

      {activeSection === "site" ? (
        loading ? (
          <p className="text-muted-foreground text-center py-12">Chargement...</p>
        ) : (
          <div className="space-y-6">
            <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Globe size={16} className="text-primary" />
                En-tête du site
              </h3>
              <div className="space-y-2">
                <Label htmlFor="site-title">Titre du site</Label>
                <Input id="site-title" value={siteTitle} onChange={(e) => setSiteTitle(e.target.value)} placeholder="PLUGS MARKET" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="site-slogan">Slogan</Label>
                <Input id="site-slogan" value={siteSlogan} onChange={(e) => setSiteSlogan(e.target.value)} placeholder="DEMO TESTING APP" />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <ImagePlus size={16} className="text-primary" />
                Bannière d'arrière-plan
              </h3>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                onChange={(e) => { const file = e.target.files?.[0]; if (file) handleUpload(file); e.target.value = ""; }} />

              {!bannerUrl ? (
                <div className="space-y-2">
                  <button type="button" disabled={uploading} onClick={() => fileInputRef.current?.click()}
                    className="w-full h-32 rounded-lg border-2 border-dashed border-border hover:border-primary/50 transition-colors flex flex-col items-center justify-center gap-2 text-muted-foreground disabled:opacity-50">
                    {uploading ? <Loader2 size={24} className="animate-spin text-primary" /> : (
                      <><Upload size={24} /><span className="text-xs">Cliquez pour uploader une image</span><span className="text-[10px]">JPG, PNG, WebP · Max 5 Mo</span></>
                    )}
                  </button>
                  <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={() => setPickerOpen("banner")}>
                    <FolderOpen size={14} /> Choisir depuis la bibliothèque
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative rounded-lg overflow-hidden border border-border">
                    <img src={bannerUrl} alt="Aperçu bannière" className="w-full h-32 object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
                    <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center gap-1">
                      <span className="font-display text-lg font-black tracking-wider text-white">{siteTitle || "TITRE"}</span>
                      <span className="text-white/70 text-[10px] tracking-widest uppercase">{siteSlogan || "SLOGAN"}</span>
                    </div>
                  </div>
                                      <div className="flex gap-2 flex-wrap">
                      <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                        {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Changer
                      </Button>
                      <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setPickerOpen("banner")} disabled={uploading}>
                        <FolderOpen size={14} /> Bibliothèque
                      </Button>
                      <Button variant="outline" size="sm" className="gap-1.5 text-destructive hover:text-destructive" onClick={handleRemoveBanner} disabled={uploading}>
                        <X size={14} /> Supprimer
                      </Button>
                    </div>
                </div>
              )}
              <p className="text-[10px] text-muted-foreground">Laisser vide pour un fond uni. Formats : JPG, PNG, WebP.</p>
            </div>

            <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Film size={16} className="text-primary" />
                Vidéos d'arrière-plan
              </h3>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Ajoutez une ou plusieurs vidéos qui défileront en boucle dans l'en-tête. Si plusieurs vidéos sont présentes, elles s'enchaîneront automatiquement. Les vidéos prennent le pas sur l'image de bannière.
              </p>

              <input ref={videoInputRef} type="file" accept="video/mp4,video/webm,video/quicktime,video/x-matroska" className="hidden"
                onChange={(e) => { const file = e.target.files?.[0]; if (file) handleVideoUpload(file); e.target.value = ""; }} />

              {bannerVideos.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {bannerVideos.map((url) => (
                    <div key={url} className="relative rounded-lg overflow-hidden border border-border bg-black">
                      <video src={url} className="w-full h-24 object-cover" muted playsInline preload="metadata" />
                      <button
                        type="button"
                        onClick={() => handleRemoveVideo(url)}
                        disabled={removingVideo === url}
                        className="absolute top-1 right-1 h-7 w-7 rounded-md bg-black/70 hover:bg-destructive text-white flex items-center justify-center disabled:opacity-50"
                        title="Supprimer"
                      >
                        {removingVideo === url ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={uploadingVideo} onClick={() => videoInputRef.current?.click()}
                  className="h-20 rounded-lg border-2 border-dashed border-border hover:border-primary/50 transition-colors flex flex-col items-center justify-center gap-1 text-muted-foreground disabled:opacity-50">
                  {uploadingVideo ? <Loader2 size={20} className="animate-spin text-primary" /> : (
                    <><Upload size={18} /><span className="text-xs">Uploader</span><span className="text-[10px]">Compression auto</span></>
                  )}
                </button>
                <button type="button" disabled={uploadingVideo} onClick={() => setPickerOpen("banner_video")}
                  className="h-20 rounded-lg border-2 border-dashed border-border hover:border-primary/50 transition-colors flex flex-col items-center justify-center gap-1 text-muted-foreground disabled:opacity-50">
                  <FolderOpen size={18} />
                  <span className="text-xs">Bibliothèque</span>
                  <span className="text-[10px]">Réutiliser une vidéo</span>
                </button>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Home size={16} className="text-primary" />
                Page d'accueil par défaut
              </h3>
              <p className="text-[11px] text-muted-foreground">Choisissez ce qui s'affiche sous la bannière : le catalogue de produits ou une page d'accueil dynamique (carrousels produits & blog).</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setHomeLayout("catalog")}
                  className={`flex-1 flex items-center justify-center gap-2 px-3 py-3 rounded-lg border transition-colors ${homeLayout === "catalog" ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                >
                  <LayoutGrid size={18} />
                  <span className="text-sm font-medium">Catalogue</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHomeLayout("home_page")}
                  className={`flex-1 flex items-center justify-center gap-2 px-3 py-3 rounded-lg border transition-colors ${homeLayout === "home_page" ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                >
                  <Newspaper size={18} />
                  <span className="text-sm font-medium">Home Page</span>
                </button>
              </div>
              {homeLayout === "home_page" && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => goToSection("home_page_config")}
                >
                  <LayoutGrid size={16} /> Configurer la Home Page
                </Button>
              )}
            </div>

            <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <LayoutGrid size={16} className="text-primary" />
                Affichage produits par défaut
              </h3>
              <p className="text-[11px] text-muted-foreground">Vue par défaut pour les nouveaux visiteurs avant qu'ils choisissent eux-mêmes.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDefaultViewMode("list")}
                  className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-lg border transition-colors ${defaultViewMode === "list" ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                >
                  <List size={18} />
                  <span className="text-sm font-medium">Liste</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDefaultViewMode("grid")}
                  className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-lg border transition-colors ${defaultViewMode === "grid" ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                >
                  <LayoutGrid size={18} />
                  <span className="text-sm font-medium">Grille</span>
                </button>
              </div>
            </div>

            
              <Button className="w-full gap-2" onClick={handleSave} disabled={saving}>
                <Save size={16} /> {saving ? "Enregistrement..." : "Enregistrer les modifications"}
              </Button>
            
          </div>
        )
      ) : activeSection === "social" ? (
        loadingSocial ? (
          <p className="text-muted-foreground text-center py-12">Chargement...</p>
        ) : (
          <div className="space-y-4">
            <input ref={iconInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && editingIconId !== null) {
                  const idx = socialLinks.findIndex(l => l.id === editingIconId);
                  if (idx >= 0) handleIconUpload(file, idx);
                }
                e.target.value = "";
              }} />

            {socialLinks.map((link, index) => (
              <div key={link.id || index} className="p-4 rounded-xl bg-card card-neon-border space-y-3">
                <div className="flex items-center gap-2">
                  <GripVertical size={16} className="text-muted-foreground" />
                  <span className="text-xs text-muted-foreground font-medium">Lien {index + 1}</span>
                                      <Button variant="ghost" size="icon" className="ml-auto h-7 w-7 text-destructive" onClick={() => removeSocialLink(index)}>
                      <Trash2 size={14} />
                    </Button>
                </div>

                <div className="flex items-center gap-3">
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                       
                        className="w-12 h-12 rounded-lg border border-border hover:border-primary/50 transition-colors flex items-center justify-center overflow-hidden shrink-0 disabled:opacity-50"
                      >
                        {uploadingIcon === link.id ? (
                          <Loader2 size={16} className="animate-spin text-primary" />
                        ) : link.icon_url ? (
                          <img src={link.icon_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <ImagePlus size={16} className="text-muted-foreground" />
                        )}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-56 p-3" side="right" align="start">
                      <p className="text-xs font-medium text-foreground mb-2">Icônes prédéfinies</p>
                      {iconPresets.length > 0 ? (
                        <div className="grid grid-cols-4 gap-2 mb-3">
                          {iconPresets.map((pi) => (
                            <button
                              key={pi.id}
                              type="button"
                              onClick={() => updateSocialLink(index, "icon_url", pi.icon_url)}
                              className={`w-10 h-10 rounded-lg border overflow-hidden transition-colors ${link.icon_url === pi.icon_url ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50"}`}
                              title={pi.label}
                            >
                              <img src={pi.icon_url} alt={pi.label} className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground mb-3">Aucune icône. Uploadez-en pour les ajouter ici.</p>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full gap-1.5 text-xs"
                        disabled={uploadingIcon === link.id}
                        onClick={() => { setEditingIconId(link.id || null); iconInputRef.current?.click(); }}
                      >
                        <Upload size={12} /> Image personnalisée
                      </Button>
                      {link.icon_url && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full gap-1.5 text-xs mt-1 text-destructive hover:text-destructive"
                          onClick={() => updateSocialLink(index, "icon_url", "")}
                        >
                          <X size={12} /> Retirer l'icône
                        </Button>
                      )}
                    </PopoverContent>
                  </Popover>
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs">Titre</Label>
                    <Input value={link.title} onChange={(e) => updateSocialLink(index, "title", e.target.value)} placeholder="Telegram" className="h-8 text-sm" />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Lien (URL)</Label>
                  <Input value={link.url} onChange={(e) => updateSocialLink(index, "url", e.target.value)} placeholder="https://t.me/..." className="h-8 text-sm" />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Description</Label>
                  <Input value={link.description} onChange={(e) => updateSocialLink(index, "description", e.target.value)} placeholder="Rejoignez notre communauté" className="h-8 text-sm" />
                </div>
              </div>
            ))}

            
              <>
                <Button variant="outline" className="w-full gap-2" onClick={addSocialLink}>
                  <Plus size={16} /> Ajouter un lien
                </Button>
                <Button className="w-full gap-2" onClick={saveSocialLinks} disabled={savingSocial}>
                  <Save size={16} /> {savingSocial ? "Enregistrement..." : "Enregistrer les liens"}
                </Button>
              </>
            
          </div>
        )
      ) : activeSection === "rocket" ? (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Rocket size={16} className="text-primary" />
              Mini-jeu Rocket
            </h3>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Jeu de la fusée intégré à la boutique : les joueurs misent avec leur solde en euros et les gains
              sont recrédités sur ce même solde. Manches communes à tous les joueurs (solo ou multijoueur).
            </p>

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <Label htmlFor="rocket-enabled">Activer le jeu</Label>
                <p className="text-[10px] text-muted-foreground">Visible sur le site et dans la Mini App Telegram.</p>
              </div>
              <Switch id="rocket-enabled" checked={rocketEnabled} onCheckedChange={setRocketEnabled} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="rocket-label">Libellé du bouton</Label>
              <Input id="rocket-label" value={rocketLabel} maxLength={40} onChange={(e) => setRocketLabel(e.target.value)} placeholder="Rocket" />
            </div>

            <div className="space-y-2">
              <Label htmlFor="rocket-desc">Description courte</Label>
              <Input id="rocket-desc" value={rocketDescription} maxLength={200} onChange={(e) => setRocketDescription(e.target.value)} placeholder="Misez et encaissez avant l'explosion" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="rocket-min">Mise mini (points)</Label>
                <Input id="rocket-min" inputMode="numeric" value={rocketMinBet} onChange={(e) => setRocketMinBet(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rocket-max">Mise maxi (points)</Label>
                <Input id="rocket-max" inputMode="numeric" value={rocketMaxBet} onChange={(e) => setRocketMaxBet(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rocket-default">Mise par défaut (points)</Label>
                <Input id="rocket-default" inputMode="numeric" value={rocketDefaultBet} onChange={(e) => setRocketDefaultBet(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rocket-edge">Marge maison (%)</Label>
                <Input id="rocket-edge" inputMode="decimal" value={rocketEdge} onChange={(e) => setRocketEdge(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rocket-payout">Gain maxi (points)</Label>
                <Input id="rocket-payout" inputMode="numeric" value={rocketMaxPayout} onChange={(e) => setRocketMaxPayout(e.target.value)} />
              </div>
              <div className="space-y-2 col-span-2">
                <Label htmlFor="rocket-betting">Durée des mises (secondes)</Label>
                <Input id="rocket-betting" inputMode="numeric" value={rocketBettingSeconds} onChange={(e) => setRocketBettingSeconds(e.target.value)} />
              </div>
            </div>

            <div className="p-3 rounded-lg bg-muted/40 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <Label htmlFor="rocket-bots-enabled">Joueurs fictifs d'ambiance</Label>
                  <p className="text-[10px] text-muted-foreground">Génère des bots dynamiques pour avoir toujours 5 à 15 joueurs visibles dans la manche. Aucun impact financier.</p>
                </div>
                <Switch id="rocket-bots-enabled" checked={rocketBotsEnabled} onCheckedChange={setRocketBotsEnabled} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="rocket-bots-min">Bots minimum</Label>
                  <Input id="rocket-bots-min" inputMode="numeric" value={rocketBotsMin} onChange={(e) => setRocketBotsMin(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rocket-bots-max">Bots maximum</Label>
                  <Input id="rocket-bots-max" inputMode="numeric" value={rocketBotsMax} onChange={(e) => setRocketBotsMax(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rocket-bots-min-bet">Mise mini bot (points)</Label>
                  <Input id="rocket-bots-min-bet" inputMode="numeric" value={rocketBotsMinBet} onChange={(e) => setRocketBotsMinBet(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rocket-bots-max-bet">Mise maxi bot (points)</Label>
                  <Input id="rocket-bots-max-bet" inputMode="numeric" value={rocketBotsMaxBet} onChange={(e) => setRocketBotsMaxBet(e.target.value)} />
                </div>
              </div>
            </div>


            <Button className="w-full gap-2" onClick={handleSaveRocket} disabled={savingRocket}>
              {savingRocket ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              Enregistrer
            </Button>
          </div>

          <AdminRocketStats maxPayout={Number(rocketMaxPayout.replace(",", ".")) || 0} />
        </div>
      ) : activeSection === "pwa" ? (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Smartphone size={16} className="text-primary" />
              Icône de l'application
            </h3>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Cette icône sera utilisée lorsque les utilisateurs ajoutent le site en raccourci sur leur écran d'accueil mobile (via "Ajouter à l'écran d'accueil" dans le navigateur). Format carré recommandé (512×512 px minimum).
            </p>

            <input ref={pwaIconInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) handlePwaIconUpload(file); e.target.value = ""; }} />

            {!pwaIconUrl ? (
              <button type="button" disabled={uploadingPwaIcon} onClick={() => pwaIconInputRef.current?.click()}
                className="w-full h-32 rounded-lg border-2 border-dashed border-border hover:border-primary/50 transition-colors flex flex-col items-center justify-center gap-2 text-muted-foreground disabled:opacity-50">
                {uploadingPwaIcon ? <Loader2 size={24} className="animate-spin text-primary" /> : (
                  <><Upload size={24} /><span className="text-xs">Cliquez pour uploader une icône</span><span className="text-[10px]">JPG, PNG, WebP · Carré 512×512 · Max 2 Mo</span></>
                )}
              </button>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden border border-border shadow-lg shrink-0">
                    <img src={pwaIconUrl} alt="Icône app" className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground">{siteTitle || "Mon App"}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Aperçu du raccourci écran d'accueil</p>
                  </div>
                </div>
                                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => pwaIconInputRef.current?.click()} disabled={uploadingPwaIcon}>
                      {uploadingPwaIcon ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Changer
                    </Button>
                    <Button variant="outline" size="sm" className="gap-1.5 text-destructive hover:text-destructive" onClick={handleRemovePwaIcon} disabled={uploadingPwaIcon}>
                      <X size={14} /> Supprimer
                    </Button>
                  </div>
              </div>
            )}
          </div>

          {/* Identité de l'app */}
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Globe size={16} className="text-primary" />
              Identité de l'application
            </h3>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Ces champs s'affichent sur Android (Chrome, Samsung Internet, Firefox), iOS (Safari) et Windows lors de l'installation.
            </p>
            <div className="space-y-2">
              <Label htmlFor="pwa-name">Nom complet</Label>
              <Input id="pwa-name" maxLength={60} value={pwaName} onChange={(e) => setPwaName(e.target.value)} placeholder={siteTitle || "Mon Application"} />
              <p className="text-[10px] text-muted-foreground">Affiché dans la boîte d'installation. Si vide, le titre du site est utilisé.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pwa-short">Nom court (12 caractères max)</Label>
              <Input id="pwa-short" maxLength={12} value={pwaShortName} onChange={(e) => setPwaShortName(e.target.value)} placeholder="MonApp" />
              <p className="text-[10px] text-muted-foreground">Affiché sous l'icône sur l'écran d'accueil iOS/Android.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pwa-desc">Description</Label>
              <Input id="pwa-desc" maxLength={300} value={pwaDescription} onChange={(e) => setPwaDescription(e.target.value)} placeholder="Description courte de l'application" />
            </div>
          </div>

          {/* Couleurs */}
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Palette size={16} className="text-primary" />
              Couleurs système
            </h3>
            <div className="space-y-2">
              <Label htmlFor="pwa-theme-color">Couleur de thème (barre d'état)</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={pwaThemeColor} onChange={(e) => setPwaThemeColor(e.target.value)} className="h-10 w-14 rounded-md border border-border bg-transparent cursor-pointer" />
                <Input id="pwa-theme-color" value={pwaThemeColor} onChange={(e) => setPwaThemeColor(e.target.value)} placeholder="#09090b" className="font-mono text-sm" />
              </div>
              <p className="text-[10px] text-muted-foreground">Couleur de la barre d'état (Chrome Android, Edge, Safari iOS 15+).</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pwa-bg-color">Couleur de fond (splash screen)</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={pwaBackgroundColor} onChange={(e) => setPwaBackgroundColor(e.target.value)} className="h-10 w-14 rounded-md border border-border bg-transparent cursor-pointer" />
                <Input id="pwa-bg-color" value={pwaBackgroundColor} onChange={(e) => setPwaBackgroundColor(e.target.value)} placeholder="#09090b" className="font-mono text-sm" />
              </div>
              <p className="text-[10px] text-muted-foreground">Affichée pendant le chargement de l'app installée.</p>
            </div>
          </div>

          {/* Affichage & comportement */}
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Smartphone size={16} className="text-primary" />
              Affichage & comportement
            </h3>
            <div className="space-y-2">
              <Label>Mode d'affichage</Label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { v: "standalone", l: "Standalone", d: "App native (recommandé)" },
                  { v: "fullscreen", l: "Plein écran", d: "Cache la barre d'état" },
                  { v: "minimal-ui", l: "Minimal", d: "Garde quelques contrôles" },
                  { v: "browser", l: "Navigateur", d: "Comme un onglet" },
                ] as const).map(opt => (
                  <button key={opt.v} type="button" onClick={() => setPwaDisplay(opt.v)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors ${pwaDisplay === opt.v ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/50"}`}>
                    <div className="text-sm font-medium text-foreground">{opt.l}</div>
                    <div className="text-[10px] text-muted-foreground">{opt.d}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Orientation</Label>
              <div className="grid grid-cols-4 gap-2">
                {([
                  { v: "portrait", l: "Portrait" },
                  { v: "landscape", l: "Paysage" },
                  { v: "any", l: "Libre" },
                  { v: "natural", l: "Naturelle" },
                ] as const).map(opt => (
                  <button key={opt.v} type="button" onClick={() => setPwaOrientation(opt.v)}
                    className={`px-2 py-2 rounded-lg border text-xs font-medium transition-colors ${pwaOrientation === opt.v ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>
                    {opt.l}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pwa-cats">Catégories (séparées par des virgules)</Label>
              <Input id="pwa-cats" value={pwaCategoriesText} onChange={(e) => setPwaCategoriesText(e.target.value)} placeholder="shopping, business, social" />
              <p className="text-[10px] text-muted-foreground">Aide à classer l'app dans les stores tiers compatibles.</p>
            </div>
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <input type="checkbox" checked={pwaIconMaskable} onChange={(e) => setPwaIconMaskable(e.target.checked)}
                className="h-4 w-4 rounded-sm border-border accent-primary" />
              <span className="text-sm text-foreground">Icône adaptative (maskable)</span>
            </label>
            <p className="text-[10px] text-muted-foreground -mt-2">
              Permet à Android d'appliquer une forme automatique (cercle, carré arrondi…). Désactivez si votre icône a déjà sa propre forme.
            </p>
          </div>

          {/* Popup d'installation */}
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Smartphone size={16} className="text-primary" />
              Popup d'installation
            </h3>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Affiche automatiquement une notification proposant d'installer l'application aux visiteurs navigant depuis un navigateur mobile classique (iOS Safari, Chrome Android…). Ignorée pour les utilisateurs déjà dans Telegram ou dans l'app installée.
            </p>
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <input type="checkbox" checked={pwaInstallPromptEnabled} onChange={(e) => setPwaInstallPromptEnabled(e.target.checked)}
                className="h-4 w-4 rounded-sm border-border accent-primary" />
              <span className="text-sm text-foreground">{pwaInstallPromptEnabled ? "Activée" : "Désactivée"}</span>
            </label>
          </div>

          <Button className="w-full gap-2" onClick={handleSavePwa} disabled={savingPwa}>
            <Save size={16} /> {savingPwa ? "Enregistrement..." : "Enregistrer la configuration PWA"}
          </Button>
        </div>
      ) : activeSection === "theme" ? (
        <AdminTheme onEditorActive={onFullscreenEditor} />
      ) : (
        <AdminFAQ onBack={goBackToHome} embedded />
      )}

      <MediaLibraryPicker
        open={pickerOpen !== null}
        onClose={() => setPickerOpen(null)}
        accept={pickerOpen === "banner_video" ? "video" : pickerOpen === "banner" ? "image" : "all"}
        multiple={pickerOpen === "banner_video"}
        max={pickerOpen === "banner_video" ? 5 : 1}
        onSelect={handlePickFromLibrary}
      />
    </div>
  );
};

export default AdminWebsite;
