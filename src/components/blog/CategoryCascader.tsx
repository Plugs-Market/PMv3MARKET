import { useMemo } from "react";
import { BlogCategory } from "@/lib/blog";

interface Props {
  categories: BlogCategory[];
  value: string;                          // selected category id (deepest), or ""
  onChange: (id: string) => void;
  excludeId?: string;                     // pour édition catégorie : exclure soi-même et descendants
  rootLabel?: string;                     // label option racine
  allowNone?: boolean;                    // autoriser "— Aucune —" sur le 1er select
  noneLabel?: string;
}

// Renvoie le chemin (du root jusqu'à value) sous forme de tableau d'ids.
const getPath = (cats: BlogCategory[], value: string): string[] => {
  if (!value) return [];
  const byId = new Map(cats.map((c) => [c.id, c]));
  const path: string[] = [];
  let cur: BlogCategory | undefined = byId.get(value);
  while (cur) {
    path.unshift(cur.id);
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
  }
  return path;
};

const collectDescendants = (cats: BlogCategory[], rootId: string): Set<string> => {
  const ids = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const c of cats) {
      if (c.parent_id && ids.has(c.parent_id) && !ids.has(c.id)) {
        ids.add(c.id);
        added = true;
      }
    }
  }
  return ids;
};

const CategoryCascader = ({
  categories,
  value,
  onChange,
  excludeId,
  rootLabel = "— Racine (catégorie principale) —",
  allowNone = false,
  noneLabel = "— Aucune —",
}: Props) => {
  const excludedIds = useMemo(
    () => (excludeId ? collectDescendants(categories, excludeId) : new Set<string>()),
    [categories, excludeId],
  );

  const filtered = useMemo(
    () => categories.filter((c) => !excludedIds.has(c.id)),
    [categories, excludedIds],
  );

  const path = useMemo(() => getPath(filtered, value), [filtered, value]);

  const childrenOf = (parentId: string | null) =>
    filtered
      .filter((c) => (c.parent_id ?? null) === parentId)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));

  // Niveaux à afficher : un select par niveau du chemin + un select supplémentaire
  // pour les enfants du dernier id sélectionné, s'il en a.
  const parents: (string | null)[] = [null, ...path];
  const levels = parents.filter((p, idx) => {
    if (idx === 0) return true; // racine
    return true;
  });

  return (
    <div className="space-y-2">
      {levels.map((parentId, idx) => {
        const opts = childrenOf(parentId);
        if (opts.length === 0) return null;
        const selectedAtLevel = path[idx] || "";
        return (
          <select
            key={`${parentId ?? "root"}-${idx}`}
            value={selectedAtLevel}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) {
                // remonter au parent
                const parentSelected = idx === 0 ? "" : path[idx - 1] || "";
                onChange(parentSelected);
              } else {
                onChange(v);
              }
            }}
            className="w-full bg-background border border-border rounded-md px-2 py-2 text-sm"
          >
            <option value="">
              {idx === 0
                ? (allowNone ? noneLabel : rootLabel)
                : "— Choisir une sous-catégorie (optionnel) —"}
            </option>
            {opts.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        );
      })}
    </div>
  );
};

export default CategoryCascader;
