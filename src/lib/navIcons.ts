import {
  Home, Star, HelpCircle, User, MessageCircle, ShoppingCart, ShoppingBag, Heart,
  Search, Bell, Settings, Info, Phone, Mail, MapPin, Gift, Tag, Package,
  Newspaper, BookOpen, Users, Compass, Grid2x2, Layers, Sparkles, Flame,
  Wallet, CreditCard, Truck, LifeBuoy, Send, Globe, Camera, Image, Play,
  Circle, type LucideIcon,
} from "lucide-react";

export const NAV_ICONS: Record<string, LucideIcon> = {
  Home, Star, HelpCircle, User, MessageCircle, ShoppingCart, ShoppingBag, Heart,
  Search, Bell, Settings, Info, Phone, Mail, MapPin, Gift, Tag, Package,
  Newspaper, BookOpen, Users, Compass, Grid2x2, Layers, Sparkles, Flame,
  Wallet, CreditCard, Truck, LifeBuoy, Send, Globe, Camera, Image, Play, Circle,
};

export const NAV_ICON_NAMES = Object.keys(NAV_ICONS);

export const getNavIcon = (name?: string): LucideIcon => NAV_ICONS[name || ""] ?? Circle;

export type NavItemKind = "tab" | "route" | "url";

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  kind: NavItemKind;
  target: string;
}

export interface NavMenu {
  id: string;
  name: string;
  items: NavItem[];
  is_default: boolean;
  sort_order: number;
}

export const DEFAULT_NAV_ITEMS: NavItem[] = [
  { id: "menu", label: "Home", icon: "Home", kind: "tab", target: "menu" },
  { id: "reviews", label: "Avis", icon: "Star", kind: "tab", target: "reviews" },
  { id: "chat", label: "Tchat", icon: "MessageCircle", kind: "route", target: "/chat" },
  { id: "faq", label: "Infos", icon: "HelpCircle", kind: "route", target: "/infos" },
  { id: "contact", label: "Profil", icon: "User", kind: "tab", target: "contact" },
];

export const normalizeNavItems = (raw: unknown): NavItem[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x: any) => x && typeof x === "object")
    .slice(0, 8)
    .map((x: any) => ({
      id: String(x.id ?? crypto.randomUUID?.() ?? Math.random()),
      label: String(x.label ?? ""),
      icon: String(x.icon ?? "Circle"),
      kind: (["tab", "route", "url"].includes(x.kind) ? x.kind : "route") as NavItemKind,
      target: String(x.target ?? ""),
    }));
};
