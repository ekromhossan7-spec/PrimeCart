import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ImageUpload from "@/components/admin/ImageUpload";
import ColorVariantEditor, { type ColorVariant } from "@/components/admin/ColorVariantEditor";
import SizeVariantEditor from "@/components/admin/SizeVariantEditor";
import { api } from "@/lib/api";
import { toast } from "sonner";

const EMPTY_FORM = {
  id: "",
  name: "",
  slug: "",
  short_description: "",
  description: "",
  price: "",
  compare_price: "",
  purchase_price: "",
  category_id: "",
  sku: "",
  stock_quantity: "10",
  in_stock: true,
  featured: false,
  images: [] as string[],
  color_variants: [] as ColorVariant[],
  sizes: [] as string[],
};

const AdminProducts = () => {
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [p, c] = await Promise.all([
      api<any[]>("/api/admin/products").catch(() => []),
      api<any[]>("/api/categories").catch(() => []),
    ]);
    setProducts(p);
    setCategories(c);
  };

  useEffect(() => { load(); }, []);

  const openNew = () => { setForm(EMPTY_FORM); setOpen(true); };
  const openEdit = (p: any) => {
    setForm({
      id: p.id,
      name: p.name || "",
      slug: p.slug || "",
      short_description: p.short_description || "",
      description: p.description || "",
      price: String(p.price ?? ""),
      compare_price: p.compare_price !== null ? String(p.compare_price) : "",
      purchase_price: p.purchase_price !== null ? String(p.purchase_price) : "",
      category_id: p.category_id || "",
      sku: p.sku || "",
      stock_quantity: String(p.stock_quantity ?? 0),
      in_stock: p.in_stock !== false,
      featured: Boolean(p.featured),
      images: Array.isArray(p.images) ? p.images : [],
      color_variants: Array.isArray(p.color_variants) ? p.color_variants : [],
      sizes: Array.isArray(p.sizes) ? p.sizes : [],
    });
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        price: Number(form.price || 0),
        compare_price: form.compare_price ? Number(form.compare_price) : null,
        purchase_price: form.purchase_price ? Number(form.purchase_price) : null,
        stock_quantity: Number(form.stock_quantity || 0),
        category_id: form.category_id || null,
      };
      if (form.id) {
        await api(`/api/admin/products/${form.id}`, { method: "PUT", body: JSON.stringify(payload) });
        toast.success("Product updated");
      } else {
        await api("/api/admin/products", { method: "POST", body: JSON.stringify(payload) });
        toast.success("Product created");
      }
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save product");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/api/admin/products/${id}`, { method: "DELETE" });
      toast.success("Product deleted");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete product");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl">Products</h1>
          <p className="text-sm text-muted-foreground">Add, edit, and organize products with images and variants.</p>
        </div>
        <Button onClick={openNew} className="gap-1.5"><Plus className="h-4 w-4" /> Add Product</Button>
      </div>

      <Card className="border-border overflow-hidden">
        {products.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No products yet. Click "Add Product" to start building your catalog.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="text-left py-3 px-4">Product</th>
                  <th className="text-right py-3 px-4">Price</th>
                  <th className="text-right py-3 px-4">Stock</th>
                  <th className="text-left py-3 px-4">Flags</th>
                  <th className="text-right py-3 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 flex items-center gap-3">
                      <div className="h-10 w-10 rounded-lg bg-muted overflow-hidden shrink-0">
                        {p.images?.[0] && <img src={p.images[0]} alt={p.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium truncate">{p.name}</p>
                        <p className="text-xs text-muted-foreground truncate">{p.sku || p.slug}</p>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-semibold">৳{Number(p.price).toLocaleString()}</td>
                    <td className="py-3 px-4 text-right">{p.stock_quantity}</td>
                    <td className="py-3 px-4 text-xs text-muted-foreground">
                      {[p.in_stock ? "In stock" : "Out", p.featured ? "Featured" : null].filter(Boolean).join(" · ")}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex gap-1">
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => openEdit(p)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => remove(p.id)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{form.id ? "Edit Product" : "New Product"}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Name *</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
              <div className="space-y-1"><Label>Slug (auto if blank)</Label><Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></div>
              <div className="space-y-1"><Label>Price (৳) *</Label><Input type="number" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required /></div>
              <div className="space-y-1"><Label>Compare Price (৳)</Label><Input type="number" step="0.01" value={form.compare_price} onChange={(e) => setForm({ ...form, compare_price: e.target.value })} /></div>
              <div className="space-y-1"><Label>Purchase Cost (৳)</Label><Input type="number" step="0.01" value={form.purchase_price} onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} /></div>
              <div className="space-y-1">
                <Label>Category</Label>
                <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Uncategorized</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label>SKU</Label><Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></div>
              <div className="space-y-1"><Label>Stock Quantity</Label><Input type="number" value={form.stock_quantity} onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })} /></div>
            </div>
            <div className="space-y-1"><Label>Short Description</Label><Input value={form.short_description} onChange={(e) => setForm({ ...form, short_description: e.target.value })} /></div>
            <div className="space-y-1"><Label>Full Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={4} /></div>
            <div className="space-y-1.5"><Label>Images</Label><ImageUpload images={form.images} onChange={(images) => setForm({ ...form, images })} /></div>
            <div className="pt-1">
              <ColorVariantEditor variants={form.color_variants} onChange={(color_variants) => setForm({ ...form, color_variants })} />
            </div>
            <div className="space-y-1.5 pt-1">
              <Label className="text-sm font-semibold text-foreground">Sizes</Label>
              <SizeVariantEditor sizes={form.sizes} onChange={(sizes) => setForm({ ...form, sizes })} />
            </div>
            <div className="flex flex-wrap items-center gap-6 py-1">
              <div className="flex items-center gap-2.5">
                <Switch checked={form.in_stock} onCheckedChange={(v) => setForm({ ...form, in_stock: v })} />
                <Label className="cursor-pointer font-medium">In Stock</Label>
              </div>
              <div className="flex items-center gap-2.5">
                <Switch checked={form.featured} onCheckedChange={(v) => setForm({ ...form, featured: v })} />
                <Label className="cursor-pointer font-medium">Featured</Label>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} className="gap-2 bg-primary hover:bg-accent text-primary-foreground font-semibold px-5">
                <Save className="h-4 w-4" />
                {saving ? "Saving..." : form.id ? "Save Changes" : "Create Product"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminProducts;
