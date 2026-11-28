import { optimizedStorageUrl } from "@/lib/supabaseImage";
import { useState, useEffect, useRef } from "react";
import { useNavigate } from "@/lib/router-compat";
import { productPath } from "@/themes/bubbles/preview";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import { supabase } from "@/integrations/supabase/client";
import { invokeSupportTickets } from "@/lib/tickets/support-tickets-client";
import { cartInvoke } from "@/lib/cart/cart-client";
import { contactCartAction } from "@/lib/cart/contact-cart.functions";
import { usePaymentMethods, type PaymentMethodCode } from "@/hooks/usePaymentMethods";
import { useShopData } from "@/hooks/useShopData";
import BottomNav from "@/components/BottomNav";
import CartCryptoPaymentDialog from "@/components/CartCryptoPaymentDialog";
import PayPalFFPaymentDialog from "@/components/PayPalFFPaymentDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ArrowLeft, Trash2, Plus, Minus, ShoppingCart, Package, CreditCard, Loader2, Truck, FileText, Tag, X, Check, Wallet, Bitcoin, Send } from "lucide-react";
import { toast } from "sonner";

type CheckoutMethod = "balance" | PaymentMethodCode;

interface FormField {
  id: string;
  label: string;
  placeholder: string;
  type: "text" | "email" | "tel" | "number" | "textarea";
  required: boolean;
}

interface ShippingMethod {
  id: string;
  title: string;
  description: string;
  price: number;
  delivery_time: string;
  form_fields: FormField[];
}

/** A set of cart menus sharing the same list of available shipping methods. */
interface ShipGroup {
  key: string;
  label: string;
  methods: ShippingMethod[];
}

const CartPage = ({ hideBottomNav = false, browseHref = "/" }: { hideBottomNav?: boolean; browseHref?: string } = {}) => {
  const navigate = useNavigate();
  const { items, loading, removeFromCart, updateQuantity, clearCart, refreshCart } = useCart();
  const { user } = useAuth();
  const { isTelegram, user: tgUser } = useTelegram();
  const { isEnabled, loading: pmLoading } = usePaymentMethods();
  const { categories } = useShopData();
  const [checkingOut, setCheckingOut] = useState(false);
  const [shipGroups, setShipGroups] = useState<ShipGroup[]>([]);
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string>>({});
  const [loadingShipping, setLoadingShipping] = useState(false);
  // keys are `${methodId}::${fieldId}`
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [couponCode, setCouponCode] = useState("");
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<CheckoutMethod | null>(null);
  const [cryptoDialog, setCryptoDialog] = useState<{ open: boolean; method: "btc" | "ltc" | "eth" | "ton"; orderId: string; amount: number } | null>(null);
  const [paypalFFDialog, setPaypalFFDialog] = useState<{ open: boolean; orderId: string; amount: number; email: string } | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    id: string; code: string; discount_type: "percent" | "fixed";
    discount_value: number; scope: string; product_ids: string[];
  } | null>(null);

  const effectiveType = (item: typeof items[number]) =>
    item.selected_product_type || (item.product_type || "").split(",").map((s) => s.trim())[0];
  const isMeetupLikeType = (t: string | null | undefined) => t === "MEET-UP" || t === "LIVRAISON";
  const hasPostalProducts = items.some((item) => effectiveType(item) === "ENVOIE POSTAL");
  const hasMeetupProducts = items.some((item) => isMeetupLikeType(effectiveType(item)));
  const isMeetupOnly = hasMeetupProducts && !hasPostalProducts;

  // Contact links matching MEET-UP cart categories (multi-platform)
  type ContactLink = { id?: string; label: string; telegram_url: string; platform: string };
  const [contactLinks, setContactLinks] = useState<ContactLink[]>([]);
  const [meetupTicketEnabled, setMeetupTicketEnabled] = useState(true);
  const [minOrderEnabled, setMinOrderEnabled] = useState(false);
  const [minOrderAmount, setMinOrderAmount] = useState(0);

  // Custom order forms per meetup-like product type (MEET-UP / LIVRAISON)
  type MeetupForm = { product_type: string; title: string; form_fields: FormField[]; is_active: boolean };
  const [meetupForms, setMeetupForms] = useState<MeetupForm[]>([]);
  const [meetupFormValues, setMeetupFormValues] = useState<Record<string, Record<string, string>>>({});

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("site_settings")
        .select("meetup_ticket_enabled, min_order_enabled, min_order_amount")
        .eq("id", 1)
        .maybeSingle();
      setMeetupTicketEnabled(data?.meetup_ticket_enabled !== false);
      setMinOrderEnabled(!!(data as any)?.min_order_enabled);
      setMinOrderAmount(Number((data as any)?.min_order_amount) || 0);
    })();
  }, []);
  useEffect(() => {
    if (!isMeetupOnly) { setContactLinks([]); setMeetupForms([]); return; }
    const meetupCatIds = Array.from(new Set(
      items
        .filter((it) => isMeetupLikeType(effectiveType(it)))
        .flatMap((it) => it.category_ids || [])
    ));
    const typesInCart = Array.from(new Set(
      items.map((it) => effectiveType(it)).filter((t): t is string => isMeetupLikeType(t))
    ));
    (async () => {
      const linksPromise = meetupCatIds.length > 0
        ? supabase
            .from("telegram_contact_links")
            .select("id, label, telegram_url, category_ids, platform, sort_order")
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
        : Promise.resolve({ data: [] as any[] });
      const formsPromise = typesInCart.length > 0
        ? supabase
            .from("meetup_order_forms")
            .select("product_type, title, form_fields, is_active")
            .in("product_type", typesInCart)
            .eq("is_active", true)
        : Promise.resolve({ data: [] as any[] });
      const [{ data: linksData }, { data: formsData }] = await Promise.all([linksPromise, formsPromise]);
      const matches = (linksData || []).filter((l: any) =>
        Array.isArray(l.category_ids) && l.category_ids.some((cid: string) => meetupCatIds.includes(cid))
      ).map((l: any) => ({
        id: l.id,
        label: l.label,
        telegram_url: l.telegram_url,
        platform: (l.platform as string) || "telegram",
      }));
      setContactLinks(matches);
      const forms = (formsData || [])
        .filter((f: any) => Array.isArray(f.form_fields) && f.form_fields.length > 0)
        .map((f: any) => ({
          product_type: f.product_type,
          title: f.title || "",
          form_fields: f.form_fields,
          is_active: f.is_active !== false,
        }));
      setMeetupForms(forms);
    })();
  }, [isMeetupOnly, items]);

  const platformMeta = (p: string) => {
    switch (p) {
      case "potato": return { label: "Potato" };
      case "signal": return { label: "Signal" };
      case "session": return { label: "Session" };
      case "whatsapp": return { label: "WhatsApp" };
      default: return { label: "Telegram" };
    }
  };

  const handleContactOrder = async (link: ContactLink) => {
    const platform = link.platform || "telegram";
    const rawUrl = link.telegram_url.trim();

    const catNames = categories.reduce<Record<string, string>>((acc, c) => {
      acc[c.id] = c.name;
      return acc;
    }, {});
    const totalSum = items.reduce((s, it) => s + it.price * it.quantity, 0);
    const itemBlocks = items.map((it) => {
      const catName = (it.category_ids || []).map((cid) => catNames[cid]).filter(Boolean)[0] || "";
      const header = catName ? `${catName} — ${it.product_name}` : it.product_name;
      const variant = it.variant_label ? `${it.variant_label} × ${it.quantity}` : `× ${it.quantity}`;
      return `${header}\n${variant} - ${(it.price * it.quantity).toFixed(2)} €`;
    });
    const meetupLikeTypes = Array.from(
      new Set(
        items
          .map((it) => effectiveType(it))
          .filter((t): t is string => isMeetupLikeType(t)),
      ),
    );
    const orderLabel =
      meetupLikeTypes.length === 1
        ? `${meetupLikeTypes[0]} COMMANDE`
        : `MEET-UP / LIVRAISON COMMANDE`;
    const formBlocks = meetupForms.map((mf) => {
      const lines = mf.form_fields
        .map((f) => {
          const v = (meetupFormValues[mf.product_type]?.[f.id] || "").trim();
          if (!v) return null;
          return `${f.label} : ${v}`;
        })
        .filter(Boolean);
      if (lines.length === 0) return null;
      const header = mf.title?.trim() || `Formulaire ${mf.product_type}`;
      return `📝 ${header}\n${lines.join("\n")}`;
    }).filter(Boolean) as string[];

    const message =
      `🛍️ ${orderLabel} 🛍️\n\n` +
      `${itemBlocks.join("\n\n")}\n\n` +
      (formBlocks.length > 0 ? `${formBlocks.join("\n\n")}\n\n` : ``) +
      `Total : ${totalSum.toFixed(2)}€`;

    const pendingWindow = typeof window !== "undefined" ? window.open("about:blank", "_blank") : null;

    // Enregistrement de la demande (membre ou invité) avant la redirection,
    // puis vidage du panier : une demande = un envoi réel.
    void contactCartAction({
      data: {
        action: "record",
        session_token: typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") : null,
        contact_label: link.label,
        contact_platform: platform,
        contact_url: rawUrl,
        message,
        telegram: tgUser
          ? {
              id: tgUser.id,
              username: tgUser.username ?? null,
              first_name: tgUser.first_name ?? null,
              last_name: tgUser.last_name ?? null,
            }
          : null,
        items: items.map((it) => ({
          product_id: it.product_id,
          product_name: it.product_name,
          variant_id: it.variant_id,
          variant_label: it.variant_label,
          product_type: effectiveType(it) ?? it.product_type,
          category_name: (it.category_ids || []).map((cid) => catNames[cid]).filter(Boolean)[0] || null,
          quantity: it.quantity,
          price: it.price,
        })),
        form_data: meetupForms.map((mf) => ({
          product_type: mf.product_type,
          title: mf.title?.trim() || `Formulaire ${mf.product_type}`,
          fields: mf.form_fields
            .map((f) => ({ label: f.label, value: (meetupFormValues[mf.product_type]?.[f.id] || "").trim() }))
            .filter((f) => f.value.length > 0),
        })),
      },
    })
      .catch(() => null)
      .finally(() => {
        void clearCart().catch(() => {});
      });



    const openUrl = (primaryUrl: string, fallbackUrl?: string) => {
      let leftBrowser = false;
      const cleanup = () => {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window.removeEventListener("pagehide", markLeftBrowser);
        window.removeEventListener("blur", handleBlur);
      };
      const markLeftBrowser = () => {
        leftBrowser = true;
        cleanup();
        if (pendingWindow) {
          try { if (!pendingWindow.closed && pendingWindow.location.href === "about:blank") pendingWindow.close(); } catch {}
        }
      };
      const handleVisibilityChange = () => { if (document.visibilityState === "hidden") markLeftBrowser(); };
      const handleBlur = () => { window.setTimeout(() => { if (document.visibilityState === "hidden") markLeftBrowser(); }, 0); };
      document.addEventListener("visibilitychange", handleVisibilityChange);
      window.addEventListener("pagehide", markLeftBrowser, { once: true });
      window.addEventListener("blur", handleBlur);
      if (pendingWindow) pendingWindow.location.replace(primaryUrl);
      else window.location.href = primaryUrl;
      if (fallbackUrl && fallbackUrl !== primaryUrl) {
        window.setTimeout(() => {
          if (!leftBrowser && document.visibilityState === "visible") {
            if (pendingWindow) pendingWindow.location.replace(fallbackUrl);
            else window.location.href = fallbackUrl;
          }
          cleanup();
        }, 1200);
        return;
      }
      window.setTimeout(cleanup, 1200);
    };

    if (platform === "telegram") {
      const isInvite = /t\.me\/(\+|joinchat\/)/i.test(rawUrl);
      const usernameMatch = !isInvite
        ? rawUrl.match(/(?:t\.me\/|telegram\.me\/|tg:\/\/resolve\?domain=)([A-Za-z0-9_]{4,32})/i)
          ?? rawUrl.match(/^@?([A-Za-z0-9_]{4,32})$/)
        : null;
      const username = usernameMatch ? usernameMatch[1] : null;
      if (username) {
        const encoded = encodeURIComponent(message);
        toast.success("Redirection vers Telegram…");
        openUrl(`tg://resolve?domain=${username}&text=${encoded}`, `https://t.me/${username}?text=${encoded}`);
      } else {
        try { await navigator.clipboard.writeText(message); } catch {}
        toast.success("Message copié — collez-le dans Telegram puis envoyez");
        openUrl(rawUrl);
      }
      return;
    }

    if (platform === "whatsapp") {
      const encoded = encodeURIComponent(message);
      const sep = rawUrl.includes("?") ? "&" : "?";
      toast.success("Redirection vers WhatsApp…");
      openUrl(`${rawUrl}${sep}text=${encoded}`);
      return;
    }

    // signal / potato / session : pas de pré-remplissage standard → copie + ouverture
    const copyToClipboard = async (text: string) => {
      // 1) API moderne
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch {}
      // 2) Fallback synchrone execCommand (préserve le geste utilisateur)
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch {}
      return false;
    };

    const copied = await copyToClipboard(message);
    const pLabel = platformMeta(platform).label;
    if (platform === "session") {
      toast.success(copied ? `ID Session copié — collez sur ${pLabel}` : `Copiez ce message puis collez-le sur ${pLabel}`);
    } else {
      toast.success(copied ? `Message copié — collez-le dans ${pLabel} puis envoyez` : `Copiez le message puis collez-le dans ${pLabel}`);
    }
    // Laisse au navigateur le temps d'enregistrer le presse-papier avant de quitter
    window.setTimeout(() => openUrl(rawUrl), 150);
  };


  useEffect(() => {
    if (!hasPostalProducts) {
      setShipGroups([]);
      setSelectedByGroup({});
      setFormValues({});
      return;
    }
    const fetchShipping = async () => {
      setLoadingShipping(true);

      const postalItems = items.filter((it) => effectiveType(it) === "ENVOIE POSTAL");
      const postalCatIds = Array.from(new Set(postalItems.flatMap((it) => it.category_ids || [])));

      const [{ data: methods }, csmRes] = await Promise.all([
        supabase
          .from("shipping_methods")
          .select("id, title, description, price, delivery_time, form_fields")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        postalCatIds.length > 0
          ? supabase
              .from("category_shipping_methods")
              .select("category_id, shipping_method_id")
              .in("category_id", postalCatIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const all = (methods || []) as unknown as ShippingMethod[];

      const byCat: Record<string, Set<string>> = {};
      for (const r of (csmRes.data || []) as any[]) {
        if (!byCat[r.category_id]) byCat[r.category_id] = new Set();
        byCat[r.category_id].add(r.shipping_method_id);
      }

      // Available methods per cart item: union across the menus it belongs to.
      // A menu without any assignment means "no restriction".
      type Bucket = { ids: string[]; cats: Set<string> };
      const buckets: Bucket[] = [];
      for (const it of postalItems) {
        const cats = (it.category_ids || []).filter(Boolean);
        let unrestricted = cats.length === 0;
        const allowed = new Set<string>();
        for (const cid of cats) {
          const set = byCat[cid];
          if (!set || set.size === 0) { unrestricted = true; continue; }
          set.forEach((id) => allowed.add(id));
        }
        const ids = unrestricted ? all.map((m) => m.id) : all.filter((m) => allowed.has(m.id)).map((m) => m.id);
        const key = [...ids].sort().join(",");
        const existing = buckets.find((b) => [...b.ids].sort().join(",") === key);
        if (existing) cats.forEach((c) => existing.cats.add(c));
        else buckets.push({ ids, cats: new Set(cats) });
      }

      // Merge buckets sharing at least one common method: a mode offered by both
      // menus only has to be selected (and paid) once.
      let changed = true;
      while (changed && buckets.length > 1) {
        changed = false;
        outer: for (let i = 0; i < buckets.length; i++) {
          for (let j = i + 1; j < buckets.length; j++) {
            const inter = buckets[i].ids.filter((id) => buckets[j].ids.includes(id));
            if (inter.length > 0) {
              buckets[i] = { ids: inter, cats: new Set([...buckets[i].cats, ...buckets[j].cats]) };
              buckets.splice(j, 1);
              changed = true;
              break outer;
            }
          }
        }
      }

      const nameMap: Record<string, string> = {};
      for (const c of categories as any[]) {
        nameMap[c.id] = c.name;
        for (const s of c.subcategories || []) nameMap[s.id] = s.name;
      }

      const groups: ShipGroup[] = buckets.map((b, idx) => ({
        key: `g${idx}-${[...b.ids].sort().join("-")}`,
        label: Array.from(b.cats).map((c) => nameMap[c]).filter(Boolean).join(" · "),
        methods: all.filter((m) => b.ids.includes(m.id)),
      }));

      setShipGroups(groups);
      setSelectedByGroup((prev) => {
        const next: Record<string, string> = {};
        for (const g of groups) {
          const keep = prev[g.key];
          if (keep && g.methods.some((m) => m.id === keep)) next[g.key] = keep;
          else if (g.methods.length === 1) next[g.key] = g.methods[0].id;
        }
        return next;
      });
      setLoadingShipping(false);
    };
    fetchShipping();
  }, [hasPostalProducts, items, categories]);

  const selectedShippingMethods = shipGroups
    .map((g) => g.methods.find((m) => m.id === selectedByGroup[g.key]))
    .filter((m): m is ShippingMethod => !!m);
  const shippingCost = selectedShippingMethods.reduce((s, m) => s + Number(m.price || 0), 0);

  const itemsTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);

  // Calculate coupon discount
  let discount = 0;
  if (appliedCoupon) {
    let discountBase = itemsTotal;
    if (appliedCoupon.scope === "products" && appliedCoupon.product_ids.length > 0) {
      discountBase = items
        .filter((item) => appliedCoupon.product_ids.includes(item.product_id))
        .reduce((sum, item) => sum + item.price * item.quantity, 0);
    }
    if (appliedCoupon.discount_type === "percent") {
      discount = discountBase * (appliedCoupon.discount_value / 100);
    } else {
      discount = Math.min(appliedCoupon.discount_value, discountBase);
    }
    discount = Math.round(discount * 100) / 100;
  }

  const total = Math.max(0, itemsTotal + (hasPostalProducts ? shippingCost : 0) - discount);
  const belowMinimum = minOrderEnabled && minOrderAmount > 0 && items.length > 0 && itemsTotal < minOrderAmount;
  const missingForMinimum = belowMinimum ? Math.max(0, minOrderAmount - itemsTotal) : 0;
  const balance = user?.balance_eur ?? 0;
  const balanceCanAfford = balance >= total;
  const needsShipping = hasPostalProducts && (shipGroups.length === 0 || shipGroups.some((g) => !selectedByGroup[g.key]));

  // Available payment methods: balance (if affordable) + admin-enabled methods
  const availableMethods: { code: CheckoutMethod; label: string; icon: typeof Wallet; hint?: string }[] = [];
  if (balanceCanAfford) availableMethods.push({ code: "balance", label: "Mon solde", icon: Wallet, hint: `${balance.toFixed(2)} € disponibles` });
  if (isEnabled("btc")) availableMethods.push({ code: "btc", label: "Bitcoin (BTC)", icon: Bitcoin });
  if (isEnabled("ltc")) availableMethods.push({ code: "ltc", label: "Litecoin (LTC)", icon: Bitcoin });
  if (isEnabled("eth")) availableMethods.push({ code: "eth", label: "Ethereum (ETH)", icon: Bitcoin });
  if (isEnabled("ton")) availableMethods.push({ code: "ton", label: "Toncoin (TON)", icon: Bitcoin });
  if (isEnabled("pcs")) availableMethods.push({ code: "pcs", label: "Coupon PCS", icon: CreditCard, hint: "Validation manuelle" });
  if (isEnabled("paypal_ff")) availableMethods.push({ code: "paypal_ff", label: "PayPal Friends & Family", icon: CreditCard, hint: "Validation manuelle" });
  if (isEnabled("btcpay")) availableMethods.push({ code: "btcpay", label: "BTCPay (Bitcoin / Lightning)", icon: Bitcoin, hint: "Page de paiement sécurisée" });

  useEffect(() => {
    if (!selectedPaymentMethod && availableMethods.length > 0) {
      setSelectedPaymentMethod(availableMethods[0].code);
    } else if (selectedPaymentMethod && !availableMethods.some(m => m.code === selectedPaymentMethod)) {
      setSelectedPaymentMethod(availableMethods[0]?.code ?? null);
    }
  }, [availableMethods.map(m => m.code).join(","), selectedPaymentMethod]);

  const shippingFormBlocks = selectedShippingMethods.map((m) => ({
    method: m,
    fields: (Array.isArray(m.form_fields) ? m.form_fields : []) as FormField[],
  }));

  const requiredFieldsFilled = shippingFormBlocks.every((b) =>
    b.fields
      .filter((f) => f.required)
      .every((f) => (formValues[`${b.method.id}::${f.id}`] || "").trim().length > 0)
  );

  const needsFormData = hasPostalProducts && !requiredFieldsFilled;

  // MEET-UP / LIVRAISON forms: every required field across active forms must be filled
  const meetupFormsFilled = meetupForms.every((mf) =>
    mf.form_fields
      .filter((f) => f.required)
      .every((f) => (meetupFormValues[mf.product_type]?.[f.id] || "").trim().length > 0)
  );

  const handleValidateCoupon = async () => {
    if (!couponCode.trim()) return;
    setValidatingCoupon(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await cartInvoke({
        body: { action: "validate_coupon", token, coupon_code: couponCode.trim() },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Code invalide");
        setAppliedCoupon(null);
      } else {
        setAppliedCoupon(data.coupon);
        toast.success(`Coupon ${data.coupon.code} appliqué ! 🎉`);
      }
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setValidatingCoupon(false);
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponCode("");
  };

  const checkoutDone = useRef(false);

  const handleMeetupCheckout = async () => {
    if (checkingOut || checkoutDone.current) return;
    if (!user || items.length === 0) return;
    if (belowMinimum) {
      toast.error(`Il manque ${missingForMinimum.toFixed(2)} € pour atteindre le minimum de ${minOrderAmount.toFixed(2)} €`);
      return;
    }
    setCheckingOut(true);
    checkoutDone.current = true;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await cartInvoke({
        body: { action: "meetup_checkout", token },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur");
        checkoutDone.current = false;
        return;
      }
      toast.success("Ticket de vérification créé");
      refreshCart();
      navigate(`/?tab=contact&orders=1&ticket=${data.order_id}`, { replace: true });
    } catch {
      toast.error("Erreur de connexion");
      checkoutDone.current = false;
    } finally {
      setCheckingOut(false);
      setTimeout(() => { checkoutDone.current = false; }, 1000);
    }
  };

  const handleCheckout = async () => {
    if (checkingOut || checkoutDone.current) return;
    const effectiveMethod: CheckoutMethod = total <= 0 ? "balance" : (selectedPaymentMethod as CheckoutMethod);
    if (!user || items.length === 0 || !effectiveMethod) return;
    if (effectiveMethod === "balance" && total > 0 && !balanceCanAfford) return;
    if (needsShipping) { toast.error("Veuillez sélectionner un mode de livraison"); return; }
    if (needsFormData) { toast.error("Veuillez remplir les informations de livraison"); return; }
    if (belowMinimum) {
      toast.error(`Il manque ${missingForMinimum.toFixed(2)} € pour atteindre le minimum de ${minOrderAmount.toFixed(2)} €`);
      return;
    }

    setCheckingOut(true);
    checkoutDone.current = true;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const multi = shippingFormBlocks.length > 1;
      const shippingSelections = shippingFormBlocks.map((b) => {
        const info: Record<string, string> = {};
        for (const field of b.fields) {
          info[field.label] = (formValues[`${b.method.id}::${field.id}`] || "").trim();
        }
        return { shipping_method_id: b.method.id, shipping_info: info };
      });
      // Aggregated info (labels prefixed by mode when several modes are used)
      const shippingInfo: Record<string, string> = {};
      for (const b of shippingFormBlocks) {
        for (const field of b.fields) {
          const label = multi ? `${b.method.title} — ${field.label}` : field.label;
          shippingInfo[label] = (formValues[`${b.method.id}::${field.id}`] || "").trim();
        }
      }

      const { data, error } = await cartInvoke({
        body: {
          action: "checkout",
          token,
          payment_method: effectiveMethod,
          ...(hasPostalProducts && shippingSelections.length > 0
            ? {
                shipping_method_id: shippingSelections[0].shipping_method_id,
                shipping_method_ids: shippingSelections.map((s) => s.shipping_method_id),
                shipping_selections: shippingSelections,
                shipping_info: shippingInfo,
              }
            : {}),
          ...(appliedCoupon ? { coupon_code: appliedCoupon.code } : {}),
        },
      });
      if (error || !data?.success) {
        toast.error(data?.error || "Erreur lors de l'achat");
        checkoutDone.current = false;
        return;
      }

      const method = data.payment_method as CheckoutMethod;

      const goToOrderTicket = async (orderId: string) => {
        // Auto-create a ticket for this order and redirect into it.
        // All checkout product types (SERVICES / ENVOIE POSTAL / MEET-UP / LIVRAISON) use the ticket system.
        try {
          const { data: t } = await invokeSupportTickets({
            body: { action: "create_ticket", token, order_id: orderId },
          });

          if (t?.success) {
            navigate(`/?tab=contact&orders=1&ticket=${orderId}`, { replace: true });
            return;
          }
        } catch {}
        navigate(`/?tab=contact&orders=1&ticket=${orderId}`, { replace: true });
      };

      if (method === "balance") {
        toast.success("Commande validée ! 🎉");
        const stored = localStorage.getItem("plugs_market_user");
        if (stored) {
          try {
            const u = JSON.parse(stored);
            u.balance_eur = data.new_balance;
            localStorage.setItem("plugs_market_user", JSON.stringify(u));
            window.dispatchEvent(new Event("focus"));
          } catch {}
        }
        refreshCart();
        await goToOrderTicket(data.order_id);
      } else if (method === "pcs") {
        toast.success("Commande créée ! Envoyez vos codes PCS dans le ticket.");
        refreshCart();
        await goToOrderTicket(data.order_id);
      } else if (method === "paypal_ff") {
        refreshCart();
        setPaypalFFDialog({
          open: true,
          orderId: data.order_id,
          amount: Number(data.order_total),
          email: data.paypal_ff_email || "",
        });
      } else if (method === "btcpay") {
        refreshCart();
        if (data.btcpay_checkout_link) {
          toast.success("Redirection vers la page de paiement BTCPay…");
          window.location.href = data.btcpay_checkout_link;
        } else {
          toast.error("Lien de paiement BTCPay indisponible");
        }
      } else {
        refreshCart();
        setCryptoDialog({ open: true, method: method as "btc" | "ltc" | "eth" | "ton", orderId: data.order_id, amount: data.order_total });
      }
    } catch {
      toast.error("Erreur de connexion");
      checkoutDone.current = false;
    } finally {
      setCheckingOut(false);
      setTimeout(() => { checkoutDone.current = false; }, 1000);
    }
  };

  // Guests are allowed to view the cart only when they have eligible items
  // (MEET-UP products linked to a Telegram contact). With an empty guest cart
  // we still show the standard empty-cart screen below.

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Mini App Telegram : titre dans la bande des contrôles natifs, sans
          bouton retour interne (remplacé par le « Retour » natif). */}
      <TelegramPageHeader
        sticky
        title="Panier"
        right={items.length > 0 ? (
          <Button variant="ghost" size="sm" className="text-destructive text-xs -mr-2" onClick={() => clearCart()}>
            Vider
          </Button>
        ) : undefined}
      />
      {!isTelegram && (
        <div className="sticky top-0 z-[1100] app-top-bar app-safe-top border-b border-border px-4 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
              <ArrowLeft size={20} />
            </Button>
            <h1 className="font-display font-bold text-foreground">Panier</h1>
          </div>
          {items.length > 0 && (
            <Button variant="ghost" size="sm" className="text-destructive text-xs" onClick={() => clearCart()}>
              Vider
            </Button>
          )}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <p className="text-muted-foreground">Chargement...</p>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <ShoppingCart size={48} className="text-muted-foreground" />
          <p className="text-muted-foreground">Votre panier est vide</p>
          <Button variant="outline" onClick={() => navigate(browseHref)}>{browseHref === "/" ? "Parcourir le menu" : "Parcourir la boutique"}</Button>
        </div>
      ) : (
        <div className="px-4 py-4 space-y-3">
          {items.map((item) => (
            <div key={item.id} className="flex gap-3 p-3 rounded-xl bg-card border border-border">
              <div
                className="w-16 h-16 rounded-lg overflow-hidden bg-secondary flex-shrink-0 cursor-pointer"
                onClick={() => navigate(productPath(window.location.pathname, item.product_id))}
              >
                {item.product_image ? (
                  <img src={optimizedStorageUrl(item.product_image, { width: 160, quality: 72 })} alt={item.product_name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Package size={20} className="text-muted-foreground" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-sm font-semibold text-foreground truncate">{item.product_name}</p>
                {item.variant_label && (
                  <p className="text-xs text-muted-foreground">{item.variant_label}</p>
                )}
                {item.selected_product_type && (
                  <p className="text-[10px] uppercase font-bold text-primary tracking-wide">
                    {item.selected_product_type}
                  </p>
                )}
                <p className="text-sm font-bold text-primary">{(item.price * item.quantity).toFixed(2)} €</p>
              </div>
              <div className="flex flex-col items-end justify-between">
                <button onClick={() => removeFromCart(item.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                  <Trash2 size={16} />
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => item.quantity > 1 ? updateQuantity(item.id, item.quantity - 1) : removeFromCart(item.id)}
                    className="w-7 h-7 rounded-full bg-secondary flex items-center justify-center text-foreground hover:bg-primary/20 transition-colors"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="text-sm font-medium text-foreground w-5 text-center">{item.quantity}</span>
                  <button
                    onClick={() => updateQuantity(item.id, item.quantity + 1)}
                    className="w-7 h-7 rounded-full bg-secondary flex items-center justify-center text-foreground hover:bg-primary/20 transition-colors"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {/* Shipping Method Selector — one selector per group of menus */}
          {hasPostalProducts && (
            <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
              <div className="flex items-center gap-2 mb-2">
                <Truck size={16} className="text-primary" />
                <span className="text-sm font-semibold text-foreground">
                  {shipGroups.length > 1 ? "Modes de livraison" : "Mode de livraison"}
                </span>
              </div>
              {loadingShipping ? (
                <p className="text-xs text-muted-foreground">Chargement...</p>
              ) : shipGroups.length === 0 || shipGroups.every((g) => g.methods.length === 0) ? (
                <p className="text-xs text-destructive">Aucune méthode de livraison disponible</p>
              ) : (
                <div className="space-y-4">
                  {shipGroups.length > 1 && (
                    <p className="text-xs text-muted-foreground">
                      Votre panier contient des produits de menus aux modes d'envoi différents : sélectionnez un mode pour chaque groupe.
                    </p>
                  )}
                  {shipGroups.map((group, gi) => (
                    <div key={group.key} className="space-y-2">
                      {shipGroups.length > 1 && (
                        <p className="text-[11px] uppercase tracking-wide font-bold text-primary">
                          {group.label || `Groupe ${gi + 1}`}
                        </p>
                      )}
                      {group.methods.length === 0 ? (
                        <p className="text-xs text-destructive">
                          Aucune méthode de livraison configurée pour {group.label || "ce menu"}
                        </p>
                      ) : (
                        <RadioGroup
                          value={selectedByGroup[group.key] || ""}
                          onValueChange={(val) => setSelectedByGroup((s) => ({ ...s, [group.key]: val }))}
                          className="space-y-2"
                        >
                          {group.methods.map((method) => (
                            <label
                              key={method.id}
                              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                selectedByGroup[group.key] === method.id
                                  ? "border-primary bg-primary/5"
                                  : "border-border hover:border-muted-foreground/30"
                              }`}
                            >
                              <RadioGroupItem value={method.id} className="mt-0.5" />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between">
                                  <span className="text-sm font-medium text-foreground">{method.title}</span>
                                  <span className="text-sm font-bold text-primary">
                                    {method.price === 0 ? "Gratuit" : `${method.price.toFixed(2)} €`}
                                  </span>
                                </div>
                                {method.description && (
                                  <p className="text-xs text-muted-foreground mt-0.5">{method.description}</p>
                                )}
                                {method.delivery_time && (
                                  <p className="text-xs text-muted-foreground mt-0.5">⏱ {method.delivery_time}</p>
                                )}
                              </div>
                            </label>
                          ))}
                        </RadioGroup>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {needsShipping && shipGroups.some((g) => g.methods.length > 0) && (
                <p className="text-xs text-destructive">
                  {shipGroups.length > 1
                    ? "Veuillez sélectionner un mode de livraison pour chaque groupe"
                    : "Veuillez sélectionner un mode de livraison"}
                </p>
              )}
            </div>
          )}

          {/* Dynamic Shipping Form Fields — one block per selected mode */}
          {hasPostalProducts && shippingFormBlocks.some((b) => b.fields.length > 0) && (
            <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-4">
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-primary" />
                <span className="text-sm font-semibold text-foreground">Informations de livraison</span>
              </div>
              {shippingFormBlocks.filter((b) => b.fields.length > 0).map((block) => (
                <div key={block.method.id} className="space-y-2">
                  {shippingFormBlocks.filter((b) => b.fields.length > 0).length > 1 && (
                    <p className="text-[11px] uppercase tracking-wide font-bold text-primary">{block.method.title}</p>
                  )}
                  {block.fields.map((field) => {
                    const vKey = `${block.method.id}::${field.id}`;
                    return (
                      <div key={vKey}>
                        <Label htmlFor={`sf-${vKey}`} className="text-xs text-muted-foreground">
                          {field.label}{field.required && " *"}
                        </Label>
                        {field.type === "textarea" ? (
                          <Textarea
                            id={`sf-${vKey}`}
                            placeholder={field.placeholder}
                            value={formValues[vKey] || ""}
                            onChange={(e) => setFormValues((v) => ({ ...v, [vKey]: e.target.value }))}
                            className="mt-1"
                            rows={3}
                          />
                        ) : (
                          <Input
                            id={`sf-${vKey}`}
                            type={field.type}
                            placeholder={field.placeholder}
                            value={formValues[vKey] || ""}
                            onChange={(e) => setFormValues((v) => ({ ...v, [vKey]: e.target.value }))}
                            className="mt-1"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
              {needsFormData && (
                <p className="text-xs text-destructive">Veuillez remplir les champs requis</p>
              )}
            </div>
          )}

          {/* Coupon Code */}
          <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <Tag size={16} className="text-primary" />
              <span className="text-sm font-semibold text-foreground">Code promo</span>
            </div>
            {appliedCoupon ? (
              <div className="flex items-center justify-between p-2 rounded-lg bg-primary/10 border border-primary/30">
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-primary" />
                  <span className="text-sm font-mono font-bold text-primary">{appliedCoupon.code}</span>
                  <span className="text-xs text-muted-foreground">
                    (-{appliedCoupon.discount_type === "percent" ? `${appliedCoupon.discount_value}%` : `${appliedCoupon.discount_value}€`})
                  </span>
                </div>
                <button onClick={removeCoupon} className="text-muted-foreground hover:text-destructive transition-colors">
                  <X size={16} />
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Input
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="Entrez votre code..."
                  className="font-mono flex-1"
                  onKeyDown={(e) => { if (e.key === "Enter") handleValidateCoupon(); }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleValidateCoupon}
                  disabled={!couponCode.trim() || validatingCoupon}
                  className="shrink-0"
                >
                  {validatingCoupon ? <Loader2 size={14} className="animate-spin" /> : "Appliquer"}
                </Button>
              </div>
            )}
          </div>

          {/* Total + Balance */}
          <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-muted-foreground">Sous-total</span>
              <span className="text-sm text-foreground">{itemsTotal.toFixed(2)} €</span>
            </div>
            {hasPostalProducts && selectedShippingMethods.length > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-muted-foreground">
                  {selectedShippingMethods.length > 1
                    ? `Livraison (${selectedShippingMethods.length} modes)`
                    : "Livraison"}
                </span>
                <span className="text-sm text-foreground">
                  {shippingCost === 0 ? "Gratuit" : `${shippingCost.toFixed(2)} €`}
                </span>
              </div>
            )}
            {discount > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-primary">Réduction</span>
                <span className="text-sm font-semibold text-primary">-{discount.toFixed(2)} €</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-border pt-2">
              <span className="text-sm font-medium text-muted-foreground">Total</span>
              <span className="text-lg font-bold text-primary">{total.toFixed(2)} €</span>
            </div>
            {user && (
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Votre solde</span>
                <span className={`text-sm font-semibold ${balanceCanAfford ? "text-foreground" : "text-destructive"}`}>
                  {Number(balance).toFixed(2)} €
                </span>
              </div>
            )}
            {user && !balanceCanAfford && (
              <p className="text-xs text-muted-foreground">Solde insuffisant — choisissez un autre mode de paiement ci-dessous</p>
            )}
            {belowMinimum && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 mt-1">
                <p className="text-xs font-semibold text-destructive">
                  Minimum d'achat : {minOrderAmount.toFixed(2)} €
                </p>
                <p className="text-xs text-destructive/90 mt-0.5">
                  Il manque <span className="font-bold">{missingForMinimum.toFixed(2)} €</span> pour valider votre panier.
                </p>
              </div>
            )}
          </div>

          {isMeetupOnly ? (
            <>
              <div className="mt-4 p-4 rounded-xl bg-primary/10 border border-primary/30 space-y-2">
                <div className="flex items-start gap-2">
                  <Send size={16} className="text-primary shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-primary">MEET-UP / LIVRAISON</p>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                      {contactLinks.length > 0
                        ? (meetupTicketEnabled
                            ? <>Choisissez un moyen de contact ci-dessous. Le récapitulatif sera copié dans votre presse-papiers — il ne vous restera qu'à le coller et l'envoyer. Vous pouvez également créer un ticket de vérification : le système est entièrement interne à l'application, sans jamais la quitter, et toutes les données sont sécurisées par chiffrement.</>
                            : <>Choisissez un moyen de contact ci-dessous. Le récapitulatif sera copié dans votre presse-papiers — il ne vous restera qu'à le coller et l'envoyer.</>)
                        : (meetupTicketEnabled
                            ? "Aucun moyen de contact n'est encore assigné aux catégories de votre panier. Utilisez plutôt le ticket de vérification ci-dessous : le système est entièrement interne à l'application, sans jamais la quitter, et toutes les données sont sécurisées par chiffrement."
                            : "Aucun moyen de contact n'est encore assigné aux catégories de votre panier. Revenez plus tard pour finaliser votre commande MEET-UP.")}
                    </p>
                  </div>
                </div>
              </div>

              {/* Dynamic MEET-UP / LIVRAISON forms */}
              {meetupForms.map((mf) => (
                <div key={mf.product_type} className="mt-2 p-4 rounded-xl bg-card border border-border space-y-3">
                  <div className="flex items-center gap-2 mb-1">
                    <FileText size={16} className="text-primary" />
                    <span className="text-sm font-semibold text-foreground">
                      {mf.title?.trim() || `Formulaire ${mf.product_type}`}
                    </span>
                    <span className="text-[10px] uppercase font-bold text-primary tracking-wide ml-auto">
                      {mf.product_type}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {mf.form_fields.map((field) => (
                      <div key={field.id}>
                        <Label htmlFor={`mf-${mf.product_type}-${field.id}`} className="text-xs text-muted-foreground">
                          {field.label}{field.required && " *"}
                        </Label>
                        {field.type === "textarea" ? (
                          <Textarea
                            id={`mf-${mf.product_type}-${field.id}`}
                            placeholder={field.placeholder}
                            value={meetupFormValues[mf.product_type]?.[field.id] || ""}
                            onChange={(e) => setMeetupFormValues((v) => ({
                              ...v,
                              [mf.product_type]: { ...(v[mf.product_type] || {}), [field.id]: e.target.value },
                            }))}
                            className="mt-1"
                            rows={3}
                          />
                        ) : (
                          <Input
                            id={`mf-${mf.product_type}-${field.id}`}
                            type={field.type}
                            placeholder={field.placeholder}
                            value={meetupFormValues[mf.product_type]?.[field.id] || ""}
                            onChange={(e) => setMeetupFormValues((v) => ({
                              ...v,
                              [mf.product_type]: { ...(v[mf.product_type] || {}), [field.id]: e.target.value },
                            }))}
                            className="mt-1"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  {!meetupFormsFilled && (
                    <p className="text-xs text-destructive">Veuillez remplir les champs requis avant de contacter le vendeur.</p>
                  )}
                </div>
              ))}

              {contactLinks.length > 0 && (
                <div className={`grid ${contactLinks.length === 1 ? "grid-cols-1" : "grid-cols-2"} gap-2 mt-2`}>
                  {contactLinks.map((link) => (
                    <Button
                      key={link.id || link.label}
                      className="w-full gap-2"
                      size="lg"
                      disabled={!meetupFormsFilled || belowMinimum}
                      onClick={() => {
                        if (!meetupFormsFilled) {
                          toast.error("Veuillez remplir le formulaire avant de contacter le vendeur");
                          return;
                        }
                        handleContactOrder(link);
                      }}
                    >
                      <Send size={16} />
                      <span className="truncate">{link.label}</span>
                    </Button>
                  ))}
                </div>
              )}
              {meetupTicketEnabled && (
                <Button
                  className="w-full gap-2 mt-2"
                  size="lg"
                  variant="outline"
                  disabled={checkingOut || !meetupFormsFilled || belowMinimum}
                  onClick={handleMeetupCheckout}
                >
                  {checkingOut ? <Loader2 size={18} className="animate-spin" /> : <FileText size={18} />}
                  {checkingOut ? "Création du ticket..." : "Créer le ticket de vérification"}
                </Button>
              )}
            </>
          ) : (
            <>
              {/* Payment method selector — masqué si la commande est gratuite (0 €) */}
              {total > 0 && (
                <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-3">
                  <div className="flex items-center gap-2 mb-1">
                    <CreditCard size={16} className="text-primary" />
                    <span className="text-sm font-semibold text-foreground">Mode de paiement</span>
                  </div>
                  {pmLoading ? (
                    <div className="flex items-center justify-center py-2">
                      <Loader2 size={16} className="animate-spin text-muted-foreground" />
                    </div>
                  ) : availableMethods.length === 0 ? (
                    <p className="text-xs text-destructive">Aucun mode de paiement disponible. Contactez l'administrateur.</p>
                  ) : (
                    <RadioGroup
                      value={selectedPaymentMethod || ""}
                      onValueChange={(v) => setSelectedPaymentMethod(v as CheckoutMethod)}
                      className="space-y-2"
                    >
                      {availableMethods.map((m) => {
                        const Icon = m.icon;
                        return (
                          <label
                            key={m.code}
                            className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                              selectedPaymentMethod === m.code ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/30"
                            }`}
                          >
                            <RadioGroupItem value={m.code} />
                            <Icon size={16} className="text-primary" />
                            <span className="text-sm font-medium text-foreground flex-1">{m.label}</span>
                            {m.hint && <span className="text-xs text-muted-foreground">{m.hint}</span>}
                          </label>
                        );
                      })}
                    </RadioGroup>
                  )}
                </div>
              )}

              {/* Checkout button */}
              <Button
                className="w-full gap-2 mt-2"
                data-cart-checkout
                size="lg"
                disabled={(total > 0 && !selectedPaymentMethod) || checkingOut || needsShipping || needsFormData || (total > 0 && availableMethods.length === 0) || belowMinimum}
                onClick={handleCheckout}
              >
                {checkingOut ? <Loader2 size={18} className="animate-spin" /> : <CreditCard size={18} />}
                {checkingOut ? "Traitement..." : belowMinimum ? `Il manque ${missingForMinimum.toFixed(2)} €` : total <= 0 ? "Valider la commande gratuite" : `Payer ${total.toFixed(2)} €`}
              </Button>
            </>
          )}
        </div>
      )}

      {cryptoDialog && (
        <CartCryptoPaymentDialog
          open={cryptoDialog.open}
          onOpenChange={(v) => { if (!v) setCryptoDialog(null); }}
          method={cryptoDialog.method}
          orderId={cryptoDialog.orderId}
          amountEur={cryptoDialog.amount}
        />
      )}

      {paypalFFDialog && (
        <PayPalFFPaymentDialog
          open={paypalFFDialog.open}
          onOpenChange={(v) => {
            if (!v) {
              setPaypalFFDialog(null);
              // Navigate to ticket after dialog closes (whether validated or postponed).
              const id = paypalFFDialog.orderId;
              setTimeout(() => navigate(`/?tab=contact&orders=1&order=${id}`, { replace: true }), 50);
            }
          }}
          orderId={paypalFFDialog.orderId}
          amount={paypalFFDialog.amount}
          paypalEmail={paypalFFDialog.email}
        />
      )}

      {!hideBottomNav && <BottomNav activeTab="menu" onTabChange={() => navigate("/")} />}
    </div>
  );
};

export default CartPage;
