import { blogBase } from "@/themes/bubbles/preview";
import { ChevronRight, Folder } from "lucide-react";
import { Link } from "@/lib/router-compat";
import { BlogCategory, buildCategoryTree } from "@/lib/blog";
import { useState } from "react";

interface Node extends BlogCategory { children: Node[] }

const TreeNode = ({ node, depth }: { node: Node; depth: number }) => {
  const [open, setOpen] = useState(false);
  const hasChildren = node.children.length > 0;
  return (
    <li>
      <div className="flex items-center gap-1">
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="p-1 text-muted-foreground hover:text-primary"
            aria-label={open ? "Replier" : "Déplier"}
          >
            <ChevronRight size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
        ) : (
          <span className="w-6" />
        )}
        <Folder size={14} className="text-primary/70 shrink-0" />
        <Link
          to={`${blogBase(typeof window !== "undefined" ? window.location.pathname : "/blog")}/c/${node.slug}`}
          className="flex-1 text-sm py-1.5 text-foreground hover:text-primary truncate"
        >
          {node.name}
        </Link>
      </div>
      {hasChildren && open && (
        <ul className="ml-3 border-l border-border/40 pl-1">
          {node.children.map((c) => (
            <TreeNode key={c.id} node={c as Node} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
};

const BlogCategoryTree = ({ categories }: { categories: BlogCategory[] }) => {
  const tree = buildCategoryTree(categories) as Node[];
  if (tree.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucune catégorie pour le moment.</p>;
  }
  return (
    <ul className="space-y-0.5">
      {tree.map((n) => <TreeNode key={n.id} node={n} depth={0} />)}
    </ul>
  );
};

export default BlogCategoryTree;
