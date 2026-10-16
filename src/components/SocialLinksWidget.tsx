import { useSuspenseQuery } from "@tanstack/react-query";
import { socialLinksQuery } from "@/lib/publicQueries";
import { ExternalLink } from "lucide-react";

interface SocialLink {
  id: string;
  title: string;
  url: string;
  description: string;
  icon_url: string;
}

const SocialLinksWidget = () => {
  const { data: links } = useSuspenseQuery(socialLinksQuery());

  if (links.length === 0) return null;

  return (
    <div className="space-y-3 mb-6">
      {links.map((link) => (
        <a
          key={link.id}
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow"
        >
          {link.icon_url ? (
            <img src={link.icon_url} alt={link.title} className="w-10 h-10 rounded-lg object-cover shrink-0" />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center shrink-0">
              <ExternalLink size={20} className="text-primary" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-foreground font-medium text-sm truncate">{link.title}</p>
            {link.description && (
              <p className="text-muted-foreground text-xs truncate">{link.description}</p>
            )}
          </div>
          <ExternalLink size={16} className="text-muted-foreground shrink-0" />
        </a>
      ))}
    </div>
  );
};

export default SocialLinksWidget;
