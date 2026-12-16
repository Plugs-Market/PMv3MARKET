import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  invokeAuthLogin,
  invokeAuthRegister,
  invokeAuthRecover,
  invokeAuthLogout,
  invokeAuthCheckTelegramLinked,
} from "@/lib/auth/auth-client";
import { isTelegramContext, getTelegramInitData } from "@/lib/telegram";
import { setMediaCacheEnabled } from "@/lib/mediaCachePolicy";

async function extractInvokeError(data: unknown, error: unknown, fallback: string): Promise<string> {
  const payload = data as { error?: unknown; message?: unknown } | null;
  const fromData = typeof payload?.error === "string"
    ? payload.error
    : typeof payload?.message === "string"
      ? payload.message
      : null;
  if (fromData) return fromData;

  const err = error as { context?: Response; message?: string } | null;
  if (err?.context instanceof Response) {
    try {
      const text = await err.context.clone().text();
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (typeof parsed?.error === "string") return parsed.error;
          if (typeof parsed?.message === "string") return parsed.message;
        } catch {
          return text;
        }
      }
    } catch {}
  }
  if (err?.message && !/Edge Function returned a non-2xx/i.test(err.message) && !/Failed to fetch/i.test(err.message)) {
    return err.message;
  }
  return fallback;
}

interface AppUser {
  id: string;
  username: string;
  grade: string;
  balance_eur: number;
  points_balance: number;
  preferred_menu_id?: string | null;
  avatar_url?: string | null;
  telegram_id?: number | null;
}

interface AuthContextType {
  user: AppUser | null;
  loading: boolean;
  generateSeed: () => Promise<{ success: boolean; seed_phrase?: string; error?: string }>;
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (username: string, password: string, seedPhrase: string) => Promise<{ success: boolean; error?: string }>;
  recover: (
    seedPhrase: string,
    newPassword: string,
    newUsername?: string,
    telegramId?: number,
  ) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  savePreferredMenu: (menuId: string | null) => Promise<void>;
  loginTelegram: () => Promise<{
    success: boolean;
    error?: string;
    created?: boolean;
    credentials?: { username: string; password: string; seed_phrase: string } | null;
  }>;

  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    try {
      const { data, error } = await invokeAuthLogin({
        body: { action: "get_profile", session_token: token },
      });
      // Erreur réseau / fonction indisponible : on garde la session locale.
      if (error || !data) return;
      if (data.success && data.user) {
        setUser(data.user);
        localStorage.setItem("plugs_market_user", JSON.stringify(data.user));
        return;
      }
      // Déconnexion UNIQUEMENT si le serveur invalide explicitement la session.
      const reason = String(data.error || "");
      const hardInvalid =
        data.banned === true ||
        /session invalide/i.test(reason) ||
        /utilisateur introuvable/i.test(reason);
      if (!hardInvalid) return;
      if (data.banned) {
        try {
          const { toast } = await import("sonner");
          toast.error(data.error || "Votre compte a été banni");
        } catch {}
      }
      setUser(null);
      localStorage.removeItem("plugs_market_user");
      localStorage.removeItem("plugs_market_token");
    } catch {
      /* réseau : on conserve la session */
    }
  };


  useEffect(() => {
    // SECURITY: si on revient d'un login Discord OAuth, le session_token a été
    // émis serveur et transmis via le fragment (#) — jamais loggé côté serveur.
    try {
      const hash = window.location.hash || "";
      const m = hash.match(/discord_login=([a-f0-9]{32,})/i);
      // Audit F5 : une session reçue dans l'adresse n'est acceptée que si CET onglet a démarré
      // une connexion Discord il y a moins de 20 min (sinon : lien piégé envoyé par un tiers).
      // Drapeau dans localStorage (partagé entre onglets : Discord peut rouvrir un autre onglet).
      let pendingOk = false;
      if (m && m[1]) {
        try {
          const started = Number(localStorage.getItem("pm_discord_login_pending") || 0);
          pendingOk = started > 0 && Date.now() - started < 20 * 60 * 1000;
          localStorage.removeItem("pm_discord_login_pending");
        } catch { pendingOk = false; }
      }
      if (m && m[1] && !pendingOk) {
        const cleanUrl = window.location.pathname + window.location.search;
        window.history.replaceState(null, "", cleanUrl);
        import("sonner")
          .then(({ toast }) => toast.error("Connexion Discord à refaire depuis cette page."))
          .catch(() => {});
      } else if (m && m[1]) {
        localStorage.setItem("plugs_market_token", m[1]);
        localStorage.removeItem("plugs_market_user");
        // Nettoie l'URL pour ne pas laisser fuiter le token.
        const cleanUrl = window.location.pathname + window.location.search;
        window.history.replaceState(null, "", cleanUrl);
      } else {
        const e = hash.match(/discord_login_error=([^&]+)/i);
        if (e && e[1]) {
          const msg = decodeURIComponent(e[1]);
          const cleanUrl = window.location.pathname + window.location.search;
          window.history.replaceState(null, "", cleanUrl);
          import("sonner").then(({ toast }) => toast.error(msg)).catch(() => {});
        }
      }
    } catch {}

    const stored = localStorage.getItem("plugs_market_user");
    if (stored) {
      try { setUser(JSON.parse(stored)); } catch {}
    }
    setLoading(false);
    refreshUser();
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    // Rafraîchissement doux : toutes les 5 min, et uniquement onglet visible.
    const tick = () => { if (document.visibilityState === "visible") refreshUser(); };
    const interval = setInterval(tick, 5 * 60_000);
    return () => clearInterval(interval);
  }, [user?.id]);

  // SECURITY (Mini App Telegram) : si la session locale appartient à un compte
  // relié à un AUTRE identifiant Telegram que celui qui ouvre la Mini App, on
  // force la déconnexion et on renvoie vers la page de connexion.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!user?.id) return;
    const linkedId = Number(user.telegram_id);
    if (!Number.isFinite(linkedId) || linkedId <= 0) return;
    if (!isTelegramContext()) return;

    let cancelled = false;
    const run = async () => {
      const initData = getTelegramInitData();
      if (!initData) return;
      try {
        const { data, error } = await invokeAuthCheckTelegramLinked({
          body: { tg_init_data: initData },
        });
        if (cancelled || error || !data) return;
        if (data.verified !== true) return; // signature invalide/expirée : on ne casse rien
        const currentId = Number(data.telegram_id);
        if (!Number.isFinite(currentId) || currentId <= 0) return;
        if (currentId === linkedId) return;

        try {
          const token = localStorage.getItem("plugs_market_token");
          if (token) await invokeAuthLogout({ body: { session_token: token } });
        } catch {}
        setUser(null);
        localStorage.removeItem("plugs_market_user");
        localStorage.removeItem("plugs_market_token");
        try {
          const { toast } = await import("sonner");
          toast.error("Compte Telegram différent : vous avez été déconnecté.");
        } catch {}
        window.location.replace("/?tab=contact");
      } catch {
        /* réseau : on conserve la session */
      }
    };

    // Laisse le SDK Telegram s'initialiser avant la vérification.
    const timer = setTimeout(run, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user?.id, user?.telegram_id]);


  const generateSeed = async () => {
    try {
      const { data, error } = await invokeAuthRegister({
        body: { action: "generate_seed" },
      });
      if (error || !data?.success) {
        return { success: false, error: await extractInvokeError(data, error, "Erreur lors de la génération") };
      }
      return { success: true, seed_phrase: data.seed_phrase };
    } catch {
      return { success: false, error: "Erreur lors de la génération" };
    }
  };

  const login = async (username: string, password: string) => {
    try {
      const { data, error } = await invokeAuthLogin({
        body: { username, password },
      });
      if (error || !data?.success) {
        return { success: false, error: await extractInvokeError(data, error, "Erreur de connexion") };
      }
      const appUser = data.user as AppUser;
      setUser(appUser);
      localStorage.setItem("plugs_market_user", JSON.stringify(appUser));
      localStorage.setItem("plugs_market_token", data.session_token);
      return { success: true };
    } catch {
      return { success: false, error: "Erreur de connexion" };
    }
  };

  const register = async (username: string, password: string, seedPhrase: string) => {
    try {
      const { data, error } = await invokeAuthRegister({
        body: { username, password, seed_phrase: seedPhrase },
      });
      if (error || !data?.success) {
        return { success: false, error: await extractInvokeError(data, error, "Erreur lors de l'inscription") };
      }
      return { success: true };
    } catch {
      return { success: false, error: "Erreur lors de l'inscription" };
    }
  };

  const recover = async (
    seedPhrase: string,
    newPassword: string,
    newUsername?: string,
    telegramId?: number,
  ) => {
    try {
      const body: Record<string, unknown> = {
        seed_phrase: seedPhrase,
        new_password: newPassword,
      };
      if (newUsername?.trim()) body.new_username = newUsername.trim();
      // SECURITY: send signed Telegram initData if the user wants to attach a
      // Telegram account during recovery — never a raw telegram_id.
      if (typeof telegramId === "number") {
        const initData = (window as any)?.Telegram?.WebApp?.initData || "";
        if (initData) body.tg_init_data = initData;
      }

      const { data, error } = await invokeAuthRecover({ body });
      if (error || !data?.success) {
        return { success: false, error: await extractInvokeError(data, error, "Erreur de récupération") };
      }
      return { success: true };
    } catch {
      return { success: false, error: "Erreur de récupération" };
    }
  };

  const savePreferredMenu = async (menuId: string | null) => {
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    try {
      await invokeAuthLogin({
        body: { action: "save_preference", session_token: token, preferred_menu_id: menuId },
      });
      if (user) {
        const updated = { ...user, preferred_menu_id: menuId };
        setUser(updated);
        localStorage.setItem("plugs_market_user", JSON.stringify(updated));
      }
    } catch {}
  };

  // Le cache média est lié à l'APPAREIL : il s'active dès la première connexion
  // et n'est jamais purgé à la déconnexion ou au changement de compte.
  useEffect(() => {
    if (loading) return;
    if (user) setMediaCacheEnabled(true);
  }, [user, loading]);


  const logout = async () => {
    const token = localStorage.getItem("plugs_market_token");
    if (token) {
      try {
        await invokeAuthLogout({ body: { session_token: token } });
      } catch {}
    }
    setUser(null);
    localStorage.removeItem("plugs_market_user");
    localStorage.removeItem("plugs_market_token");
  };

  const loginTelegram = async () => {
    try {
      const initData = (window as any)?.Telegram?.WebApp?.initData || "";
      if (!initData) {
        return { success: false, error: "Ouvrez l'application depuis Telegram pour utiliser cette option." };
      }
      const { data, error } = await invokeAuthLogin({
        body: { action: "login_telegram", tg_init_data: initData },
      });
      if (error || !data?.success) {
        return { success: false, error: await extractInvokeError(data, error, "Connexion Telegram impossible") };
      }
      const appUser = data.user as AppUser;
      setUser(appUser);
      localStorage.setItem("plugs_market_user", JSON.stringify(appUser));
      localStorage.setItem("plugs_market_token", data.session_token);
      return { success: true, created: data.created === true, credentials: data.credentials ?? null };
    } catch {
      return { success: false, error: "Connexion Telegram impossible" };
    }
  };


  return (
    <AuthContext.Provider value={{ user, loading, generateSeed, login, register, recover, logout, savePreferredMenu, loginTelegram, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);