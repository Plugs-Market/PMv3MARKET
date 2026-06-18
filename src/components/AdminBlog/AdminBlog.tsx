import { useEffect, useState } from "react";
import { ArrowLeft, Newspaper, Folder, FileText, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import AdminBlogCategories from "@/components/AdminBlog/AdminBlogCategories";
import AdminBlogPosts from "@/components/AdminBlog/AdminBlogPosts";
import AdminBlogComments from "@/components/AdminBlog/AdminBlogComments";
import { scrollToPageTop } from "@/lib/scroll";

const AdminBlog = ({ onBack }: { onBack: () => void }) => {
  const [section, setSection] = useState<"home" | "categories" | "posts" | "comments">("home");
  const go = (s: typeof section) => { setSection(s); scrollToPageTop(); };

  const widgets: WidgetItem[] = [
    { id: "categories", label: "Catégories", description: "Arborescence illimitée", icon: Folder, onClick: () => go("categories") },
    { id: "posts", label: "Articles", description: "Créer & gérer les articles", icon: FileText, onClick: () => go("posts") },
    { id: "comments", label: "Commentaires", description: "Modération", icon: MessageSquare, onClick: () => go("comments") },
  ];

  if (section === "categories") return <AdminBlogCategories onBack={() => go("home")} />;
  if (section === "posts") return <AdminBlogPosts onBack={() => go("home")} />;
  if (section === "comments") return <AdminBlogComments onBack={() => go("home")} />;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Newspaper className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Forums & Blogs</h2>
      </div>
      <DraggableWidgetGrid items={widgets} storageKey="admin_blog_order" />
    </div>
  );
};

export default AdminBlog;
