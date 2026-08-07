/**
 * markdown_user — Markdown parser sécurisé pour zones de saisie utilisateur
 * (avis produit, commentaires, etc.)
 *
 * Syntaxes supportées (style Discord) :
 *   **gras**            → <strong>
 *   *italique*  ou _italique_   → <em>
 *   __souligné__        → <u>
 *   ~~barré~~           → <s>
 *   [texte](https://…)  → <a target="_blank" rel="noopener noreferrer nofollow">
 *   ```code```          → <pre><code> (block)
 *   `code`              → <code> (inline)
 *   \n                  → <br>
 *
 * Sécurité :
 *  - Tout le HTML est échappé avant traitement → impossible d'injecter
 *    des balises, attributs ou events (XSS bloqué).
 *  - Les URL ne sont autorisées que si elles commencent par http(s):// ou mailto:.
 *  - Aucune balise <script>, <iframe>, on*="…" ne peut passer.
 */

const escapeHtml = (str: string) =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const isSafeUrl = (u: string) => {
  const s = u.trim();
  return /^(https?:\/\/|mailto:)/i.test(s);
};

// Placeholder system so inner tokens don't get reparsed
function protect(str: string, store: string[]): string {
  return str.replace(/\x00/g, ""); // strip any null bytes from user input
}

export function markdownUser(input: string): string {
  if (!input) return "";

  // 1) Strip null bytes then escape HTML entirely
  let s = escapeHtml(input.replace(/\x00/g, ""));

  // 2) Extract code blocks first (```…```), replace with placeholders
  const blocks: string[] = [];
  s = s.replace(/```([\s\S]*?)```/g, (_, code) => {
    blocks.push(
      `<pre class="bg-muted/60 border border-border rounded-md p-2 my-1 overflow-x-auto"><code class="text-xs font-mono whitespace-pre-wrap break-words">${code.replace(/^\n/, "").replace(/\n$/, "")}</code></pre>`
    );
    return `\x00BLOCK${blocks.length - 1}\x00`;
  });

  // 3) Inline code `…`
  s = s.replace(/`([^`\n]+)`/g, (_, code) =>
    `<code class="bg-muted/60 px-1 py-0.5 rounded-sm text-[0.85em] font-mono">${code}</code>`
  );

  // 4) Links [text](url)
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
    if (!isSafeUrl(url)) return m;
    return `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow" class="text-primary underline underline-offset-2 hover:opacity-80">${text}</a>`;
  });

  // 5) Bold **…**
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>");

  // 6) Underline __…__
  s = s.replace(/__([^_\n]+?)__/g, "<u>$1</u>");

  // 7) Strikethrough ~~…~~
  s = s.replace(/~~([^~\n]+?)~~/g, "<s>$1</s>");

  // 8) Italics *…* or _…_
  s = s.replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, "$1<em>$2</em>");
  s = s.replace(/(^|[^_\w])_(?!\s)([^_\n]+?)_(?!\w)/g, "$1<em>$2</em>");

  // 9) Restore code blocks
  s = s.replace(/\x00BLOCK(\d+)\x00/g, (_, i) => blocks[Number(i)] || "");

  // 10) Line breaks (keep \n outside <pre>; <pre> already preserves them)
  // Split around <pre>…</pre> to avoid touching their content
  s = s
    .split(/(<pre[\s\S]*?<\/pre>)/g)
    .map((chunk) => (chunk.startsWith("<pre") ? chunk : chunk.replace(/\n/g, "<br>")))
    .join("");

  return s;
}
