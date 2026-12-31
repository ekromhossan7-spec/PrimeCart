import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

const AdminCreateOrder = ({ open, onOpenChange, onCreated }: Props) => {
  const [products, setProducts] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Dhaka");
  const [deliveryCharge, setDeliveryCharge] = useState(70);
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Array<{ product_id: string; name: string; price: number; quantity: number }>>([]);
  const [selectedProdId, setSelectedProdId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api<any[]>("/api/admin/products").then((res) => setProducts(Array.isArray(res) ? res : [])).catch(() => {});
  }, [open]);

  const addProduct = () => {
    const p = products.find((x) => x.id === selectedProdId);
    if (!p) return;
    setItems((prev) => [...prev, { product_id: p.id, name: p.name, price: p.price, quantity: 1 }]);
    setSelectedProdId("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      toast.error("Add at least one product");
      return;
    }
    setSaving(true);
    try {
      await api("/api/admin/orders", {
        method: "POST",
        body: JSON.stringify({
          guest_phone: phone,
          guest_email: email || null,
          shipping_address: { name, phone, address, city },
          items,
          delivery_charge: Number(deliveryCharge || 0),
          notes,
          order_status: "pending",
        }),
      });
      toast.success("Manual order created");
      onCreated();
      onOpenChange(false);
      setName(""); setPhone(""); setEmail(""); setAddress(""); setNotes(""); setItems([]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create order");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create Manual Order</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1"><Label>Customer Name *</Label><Input value={name} onChange={(e) => setName(e.target.value)} required /></div>
            <div className="space-y-1"><Label>Phone *</Label><Input value={phone} onChange={(e) => setPhone(e.target.value)} required /></div>
            <div className="space-y-1 sm:col-span-2"><Label>Address *</Label><Input value={address} onChange={(e) => setAddress(e.target.value)} required /></div>
            <div className="space-y-1"><Label>City</Label><Input value={city} onChange={(e) => setCity(e.target.value)} /></div>
            <div className="space-y-1"><Label>Delivery Charge (৳)</Label><Input type="number" value={deliveryCharge} onChange={(e) => setDeliveryCharge(Number(e.target.value))} /></div>
          </div>

          <div className="space-y-2 border-t pt-3">
            <Label>Add Products</Label>
            <div className="flex gap-2">
              <select
                value={selectedProdId}
                onChange={(e) => setSelectedProdId(e.target.value)}
                className="flex-1 h-10 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Select a product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} (৳{p.price})</option>
                ))}
              </select>
              <Button type="button" variant="outline" onClick={addProduct}><Plus className="h-4 w-4" /></Button>
            </div>
            {items.map((it, i) => (
              <div key={i} className="flex items-center gap-2 text-sm border rounded-lg p-2">
                <span className="flex-1 truncate">{it.name}</span>
                <Input
                  type="number"
                  min={1}
                  value={it.quantity}
                  onChange={(e) => {
                    const next = [...items];
                    next[i].quantity = Math.max(1, Number(e.target.value));
                    setItems(next);
                  }}
                  className="w-16 h-8"
                />
                <span className="tabular-nums w-20 text-right">৳{(it.price * it.quantity).toLocaleString()}</span>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setItems(items.filter((_, idx) => idx !== i))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <Label>Notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? "Creating..." : "Create Order"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AdminCreateOrder;
