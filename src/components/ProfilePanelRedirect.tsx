import { useEffect } from "react";
import { useNavigate } from "@/lib/router-compat";

/** Anciennes adresses (/referrals, /games) : ouvre le Profil sur le panneau voulu. */
export default function ProfilePanelRedirect({ panel }: { panel: "referrals" | "games" }) {
  const navigate = useNavigate();
  useEffect(() => { navigate(`/?tab=contact&panel=${panel}`, { replace: true }); }, [navigate, panel]);
  return null;
}
