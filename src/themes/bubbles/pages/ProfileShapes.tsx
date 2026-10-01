import { useState } from "react";
import ProfileSection from "@/components/ProfileSection";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

/** Profil du thème Bulles : même contenu (compte, commandes, tickets), habillage Bulles. */
export default function ProfileShapes() {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const [openOrders, setOpenOrders] = useState(params?.get("orders") === "1");
  const [ticket, setTicket] = useState<string | null>(params?.get("ticket") ?? null);
  return (
    <div className="hs-root hs-cart hs-infos hs-profile bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner pb-28">
        <ProfileSection
          bubbles
          initialShowGames={params?.get("panel") === "games"}
          initialShowReferrals={params?.get("panel") === "referrals"}
          initialShowOrders={openOrders}
          onOrdersShown={() => setOpenOrders(false)}
          initialTicketOrderId={ticket}
          onTicketShown={() => setTicket(null)}
        />
      </div>
      <ShapesNav />
    </div>
  );
}
