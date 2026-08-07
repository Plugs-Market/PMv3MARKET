import { useEffect } from "react";
import { useParams } from "@/lib/router-compat";

const DiscordVerifyPage = () => {
  const { token } = useParams();
  useEffect(() => {
    if (!token) return;
    const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/discord-verify?action=start&token=${encodeURIComponent(token)}`;
    window.location.replace(url);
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
