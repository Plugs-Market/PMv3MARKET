import { useEffect } from "react";
import { useNavigate } from "@/lib/router-compat";

/** Ancienne adresse /referrals : ouvre le Profil sur le panneau Parrainages. */
export default function ReferralsRedirect() {
  const navigate = useNavigate();
  useEffect(() => { navigate("/?tab=contact&panel=referrals", { replace: true }); }, [navigate]);
  return null;
}
