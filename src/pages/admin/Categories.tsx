import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SingleImageUpload from "@/components/admin/SingleImageUpload";
import { api } from "@/lib/api";
import { toast } from "sonner";

const AdminCategories = () => {
  const [cats, setCats] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ id: "", name: "", slug: "", description: "", image_url: "", sort_order: "0" });

  const load = async () => {
    const data = await api<any[]>("/api/categories").catch(() => []);
    setCats(data);
  };

  useEffect(() => { load(); }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = { ...form, sort_order: Number(form.sort_order || 0) };
      if (form.id) await api(`/api/admin/categories/${form.id}`, { method: "PUT", body: JSON.stringify(payload) });
      else await api("/api/admin/categories", { method: "POST", body: JSON.stringify(payload) });
      toast.success("Category saved");
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save category");
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/api/admin/categories/${id}`, { method: "DELETE" });
      toast.success("Category deleted");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete category");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display font-bold text-2xl">Categories</h1>
          <p className="text-sm text-muted-foreground">Organize products into storefront categories.</p>
        </div>
        <Button onClick={() => { setForm({ id: "", name: "", slug: "", description: "", image_url: "", sort_order: String(cats.length) }); setOpen(true); }} className="gap-1.5">
          <Plus className="h-4 w-4" /> Add Category
        </Button>
      </div>

      <Card className="border-border overflow-hidden">
        {cats.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No categories yet.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="text-left py-3 px-4">Category</th>
                <th className="text-left py-3 px-4">Slug</th>
                <th className="text-right py-3 px-4">Order</th>
                <th className="text-right py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {cats.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 px-4 flex items-center gap-3">
                    {c.image_url && <img src={c.image_url} alt={c.name} referrerPolicy="no-referrer" className="h-9 w-9 rounded object-cover" />}
                    <span className="font-medium">{c.name}</span>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">{c.slug}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{c.sort_order}</td>
                  <td className="py-3 px-4 text-right">
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setForm({ id: c.id, name: c.name, slug: c.slug, description: c.description || "", image_url: c.image_url || "", sort_order: String(c.sort_order || 0) }); setOpen(true); }}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => remove(c.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form.id ? "Edit Category" : "New Category"}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1"><Label>Name *</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
            <div className="space-y-1"><Label>Slug</Label><Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></div>
            <div className="space-y-1"><Label>Sort Order</Label><Input type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} /></div>
            <div className="space-y-1"><Label>Image</Label><SingleImageUpload image={form.image_url} onChange={(image_url) => setForm({ ...form, image_url })} /></div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit">Save</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminCategories;
