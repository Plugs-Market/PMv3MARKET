import { useEffect } from "react";
import { useParams } from "@/lib/router-compat";
import { sendSessionDevice } from "@/components/SessionDeviceRecorder";

const DiscordVerifyPage = () => {
  const { token } = useParams();
  useEffect(() => {
    if (!token) return;
    const url = `/api/public/discord-verify?action=start&token=${encodeURIComponent(token)}`;
    // 4.99.0 — fiche appareil (compte connecté), jamais bloquante.
    sendSessionDevice("discord");
    const t = window.setTimeout(() => window.location.replace(url), 800);
    return () => window.clearTimeout(t);
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
      <div className="text-center">
        <div className="animate-spin w-10 h-10 border-2 border-primary border-t-transparent rounded-full mx-auto mb-4" />
        <p className="text-sm text-muted-foreground">Redirection vers Discord…</p>
      </div>
    </div>
  );
};

export default DiscordVerifyPage;
