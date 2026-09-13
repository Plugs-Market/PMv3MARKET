import { createContext, useContext, type ReactNode } from "react";
import type { SubdomainConfig } from "./subdomains.server";

export type PublicSubdomain = Pick<
  SubdomainConfig,
  "slug" | "label" | "mode" | "target_page_slug" | "target_menu_id" | "theme_key" | "nav_menu_id" | "redirect_url"
>;

const SubdomainContext = createContext<PublicSubdomain | null>(null);

export const SubdomainProvider = ({
  value,
  children,
}: {
  value: PublicSubdomain | null;
  children: ReactNode;
}) => <SubdomainContext.Provider value={value}>{children}</SubdomainContext.Provider>;

/** Configuration du sous-domaine par lequel le visiteur est arrivé (ou null). */
export const useSubdomain = () => useContext(SubdomainContext);
