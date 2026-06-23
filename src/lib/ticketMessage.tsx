import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { markdownUser } from "@/lib/markdownUser";

export const CopyButton = ({ value, className = "" }: { value: string; className?: string }) => {
  const [copied, setCopied] = useState(false);
  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };
  return (
    <button
      type="button"
      onClick={onClick}
      title="Copier"
      aria-label="Copier"
      className={`inline-flex items-center justify-center h-6 w-6 rounded-md bg-background/40 hover:bg-background/70 border border-border/40 text-current/80 hover:text-current transition shrink-0 ${className}`}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
};

// Detect lines of the form "Label : value" (also tolerates ": " with no space before colon)
// and render a copy button next to the value. Other lines are rendered via markdownUser.
const COPYABLE_RE = /^(\s*)(.+?\s?:\s+)(.+\S)\s*$/;

export const renderTicketContent = (content: string) => {
  const lines = content.split("\n");
  return (
    <div className="text-sm whitespace-pre-wrap break-words space-y-0.5">
      {lines.map((line, i) => {
        if (line.trim() === "") return <div key={i} className="h-1" />;
        const m = line.match(COPYABLE_RE);
        if (m && m[3].length <= 400 && !/^https?:\/\//.test(m[2].trim())) {
          const [, indent, label, value] = m;
          return (
            <div key={i} className="flex items-start gap-1.5 flex-wrap">
              <span className="opacity-90">{indent}{label}</span>
              <span className="font-mono break-all">{value}</span>
              <CopyButton value={value} />
            </div>
          );
        }
        return (
          <div
            key={i}
            dangerouslySetInnerHTML={{ __html: markdownUser(line) }}
          />
        );
      })}
    </div>
  );
};
