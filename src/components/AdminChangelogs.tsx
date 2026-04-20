import { useState } from "react";
import { ArrowLeft, ScrollText, Plus, Pencil, Trash2, Eye, EyeOff, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

interface ChangelogEntry {
  id: string;
  version: string;
  title: string;
  content: string;
  is_published: boolean;
  published_at: string;
  created_at: string;
  updated_at: string;
}

interface AdminChangelogsProps {
  onBack: () => void;
  isReadOnly?: boolean;
}

const AdminChangelogs = ({ onBack, isReadOnly = false }: AdminChangelogsProps) => {
  const { token } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState({ version: "", title: "", content: "", is_published: false });

  const callApi = async (body: any) => {
    const { data, error } = await supabase.functions.invoke("admin-changelogs", {
      body: { ...body, token },
    });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);
    return data;
  };

  const { data: changelogs = [], isLoading } = useQuery({
    queryKey: ["admin-changelogs"],
    queryFn: async () => {
      const res = await callApi({ action: "list" });
      return (res.changelogs || []) as ChangelogEntry[];
    },
    enabled: !!token,
  });

  const createMutation = useMutation({
    mutationFn: () => callApi({ action: "create", ...form }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-changelogs"] });
      setIsCreating(false);
      setForm({ version: "", title: "", content: "", is_published: false });
      toast({ title: "Changelog créé" });
    },
    onError: (e: any) => toast({ title: "Erreur", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: (id: string) => callApi({ action: "update", id, ...form }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-changelogs"] });
      setEditingId(null);
      toast({ title: "Changelog mis à jour" });
    },
    onError: (e: any) => toast({ title: "Erreur", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => callApi({ action: "delete", id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-changelogs"] });
      toast({ title: "Changelog supprimé" });
    },
    onError: (e: any) => toast({ title: "Erreur", description: e.message, variant: "destructive" }),
  });

  const togglePublish = useMutation({
    mutationFn: ({ id, is_published }: { id: string; is_published: boolean }) =>
      callApi({ action: "update", id, is_published }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-changelogs"] }),
    onError: (e: any) => toast({ title: "Erreur", description: e.message, variant: "destructive" }),
  });

  const startEdit = (entry: ChangelogEntry) => {
    setEditingId(entry.id);
    setIsCreating(false);
    setForm({ version: entry.version, title: entry.title, content: entry.content, is_published: entry.is_published });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setIsCreating(false);
    setForm({ version: "", title: "", content: "", is_published: false });
  };

  const renderForm = (isEdit: boolean, entryId?: string) => (
    <div className="glass-card p-4 rounded-xl space-y-3 mb-4 card-neon-border">
      <div className="flex gap-2">
        <Input
          placeholder="Version (ex: 2.1.0)"
          value={form.version}
          onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))}
          className="w-1/3"
          disabled={isReadOnly}
        />
        <Input
          placeholder="Titre de la mise à jour"
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          className="flex-1"
          disabled={isReadOnly}
        />
      </div>
      <Textarea
        placeholder="Détail des changements...&#10;- Ajout de la fonctionnalité X&#10;- Correction du bug Y&#10;- Amélioration de Z"
        value={form.content}
        onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
        rows={6}
        disabled={isReadOnly}
      />
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Switch
            checked={form.is_published}
            onCheckedChange={(v) => setForm((f) => ({ ...f, is_published: v }))}
            disabled={isReadOnly}
          />
          Publié
        </label>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={cancelEdit}>
            <X size={16} className="mr-1" /> Annuler
          </Button>
          {!isReadOnly && (
            <Button
              size="sm"
              onClick={() => (isEdit && entryId ? updateMutation.mutate(entryId) : createMutation.mutate())}
              disabled={!form.title || createMutation.isPending || updateMutation.isPending}
            >
              <Save size={16} className="mr-1" /> {isEdit ? "Enregistrer" : "Créer"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <ScrollText className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Changelogs</h2>
        {!isReadOnly && !isCreating && !editingId && (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={() => {
              setIsCreating(true);
              setEditingId(null);
              setForm({ version: "", title: "", content: "", is_published: false });
            }}
          >
            <Plus size={16} className="mr-1" /> Nouveau
          </Button>
        )}
      </div>

      {isCreating && renderForm(false)}

      {isLoading ? (
        <p className="text-center text-muted-foreground py-8">Chargement…</p>
      ) : changelogs.length === 0 && !isCreating ? (
        <p className="text-center text-muted-foreground py-8">Aucun changelog pour le moment</p>
      ) : (
        <div className="space-y-3">
          {changelogs.map((entry) =>
            editingId === entry.id ? (
              <div key={entry.id}>{renderForm(true, entry.id)}</div>
            ) : (
              <div key={entry.id} className="glass-card p-4 rounded-xl card-neon-border">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    {entry.version && (
                      <Badge variant="secondary" className="font-mono text-xs">
                        v{entry.version}
                      </Badge>
                    )}
                    <h3 className="font-semibold text-sm">{entry.title}</h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!isReadOnly && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => togglePublish.mutate({ id: entry.id, is_published: !entry.is_published })}
                      >
                        {entry.is_published ? <Eye size={14} className="text-green-400" /> : <EyeOff size={14} className="text-muted-foreground" />}
                      </Button>
                    )}
                    {!isReadOnly && (
                      <>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(entry)}>
                          <Pencil size={14} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => {
                            if (confirm("Supprimer ce changelog ?")) deleteMutation.mutate(entry.id);
                          }}
                        >
                          <Trash2 size={14} />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {entry.content && (
                  <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-sans leading-relaxed">
                    {entry.content}
                  </pre>
                )}
                <p className="text-[10px] text-muted-foreground/60 mt-2">
                  {new Date(entry.published_at).toLocaleDateString("fr-FR", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                  {!entry.is_published && " • Brouillon"}
                </p>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};

export default AdminChangelogs;
