import { useEffect, useState } from "react";
import { Plus, Trash2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toast } from "sonner";

const EMPTY = {
  id: "",
  code: "",
  discount_type: "percentage",
  discount_value: "10",
  min_order_amount: "",
  max_uses: "",
  active: true,
};

const AdminCoupons = () => {
  const [coupons, setCoupons] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);

  const load = async () => {
    const data = await api<any[]>("/api/admin/coupons").catch(() => []);
    setCoupons(data);
  };

  useEffect(() => { load(); }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        code: form.code.toUpperCase().trim(),
        discount_value: Number(form.discount_value || 0),
        min_order_amount: form.min_order_amount ? Number(form.min_order_amount) : null,
        max_uses: form.max_uses ? Number(form.max_uses) : null,
      };
      if (form.id) await api(`/api/admin/coupons/${form.id}`, { method: "PUT", body: JSON.stringify(payload) });
      else await api("/api/admin/coupons", { method: "POST", body: JSON.stringify(payload) });
      toast.success("Coupon saved");
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save coupon");
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/api/admin/coupons/${id}`, { method: "DELETE" });
      toast.success("Coupon deleted");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete coupon");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display font-bold text-2xl">Coupons</h1>
          <p className="text-sm text-muted-foreground">Create percentage or fixed discount codes for checkout.</p>
        </div>
        <Button onClick={() => { setForm(EMPTY); setOpen(true); }} className="gap-1.5"><Plus className="h-4 w-4" /> Add Coupon</Button>
      </div>

      <Card className="border-border overflow-hidden">
        {coupons.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No coupons created yet.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="text-left py-3 px-4">Code</th>
                <th className="text-left py-3 px-4">Discount</th>
                <th className="text-right py-3 px-4">Used</th>
                <th className="text-left py-3 px-4">Status</th>
                <th className="text-right py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {coupons.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 px-4 font-semibold">{c.code}</td>
                  <td className="py-3 px-4">{c.discount_type === "percentage" ? `${c.discount_value}%` : `৳${c.discount_value}`}</td>
                  <td className="py-3 px-4 text-right">{c.used_count}{c.max_uses ? ` / ${c.max_uses}` : ""}</td>
                  <td className="py-3 px-4 text-xs">{c.active ? "Active" : "Paused"}</td>
                  <td className="py-3 px-4 text-right">
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setForm({ id: c.id, code: c.code, discount_type: c.discount_type, discount_value: String(c.discount_value), min_order_amount: c.min_order_amount ? String(c.min_order_amount) : "", max_uses: c.max_uses ? String(c.max_uses) : "", active: c.active }); setOpen(true); }}>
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
          <DialogHeader><DialogTitle>{form.id ? "Edit Coupon" : "New Coupon"}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1"><Label>Code *</Label><Input className="uppercase" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Type</Label>
                <select value={form.discount_type} onChange={(e) => setForm({ ...form, discount_type: e.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed (৳)</option>
                </select>
              </div>
              <div className="space-y-1"><Label>Value *</Label><Input type="number" value={form.discount_value} onChange={(e) => setForm({ ...form, discount_value: e.target.value })} required /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Min Order (৳)</Label><Input type="number" value={form.min_order_amount} onChange={(e) => setForm({ ...form, min_order_amount: e.target.value })} /></div>
              <div className="space-y-1"><Label>Max Uses</Label><Input type="number" value={form.max_uses} onChange={(e) => setForm({ ...form, max_uses: e.target.value })} /></div>
            </div>
            <div className="flex items-center gap-2"><Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} /><Label>Active</Label></div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit">Save Coupon</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminCoupons;
