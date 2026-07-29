export interface BlogCategory {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  sort_order?: number;
}

export interface BlogPostSummary {
  id: string;
  category_id: string | null;
  title: string;
  slug: string;
  excerpt: string | null;
  cover_image_url: string | null;
  author_name: string;
  published_at: string | null;
  views_count: number;
}

export interface BlogPost extends BlogPostSummary {
  content: string;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export interface BlogComment {
  id: string;
  post_id: string;
  /** Jamais exposé publiquement : présent uniquement côté admin. */
  user_id?: string | null;
  author_name: string;
  content: string;
  created_at: string;
  is_hidden?: boolean;
  /** Calculé côté serveur : l'utilisateur courant peut supprimer ce commentaire. */
  can_delete?: boolean;
}


export function buildCategoryTree(cats: BlogCategory[]): (BlogCategory & { children: BlogCategory[] })[] {
  const map = new Map<string, BlogCategory & { children: BlogCategory[] }>();
  cats.forEach((c) => map.set(c.id, { ...c, children: [] }));
  const roots: (BlogCategory & { children: BlogCategory[] })[] = [];
  map.forEach((c) => {
    if (c.parent_id && map.has(c.parent_id)) {
      map.get(c.parent_id)!.children.push(c);
    } else {
      roots.push(c);
    }
  });
  return roots;
}
