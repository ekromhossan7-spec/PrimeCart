import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { toast } from "sonner";

const AdminShipping = () => {
  const [rates, setRates] = useState({ inside_dhaka: 70, outside_dhaka: 130 });
  const [free, setFree] = useState({ enabled: false, min_amount: 3000 });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=shipping_rates,free_delivery")
      .then((res) => {
        if (res.shipping_rates) setRates((p) => ({ ...p, ...res.shipping_rates }));
        if (res.free_delivery) setFree((p) => ({ ...p, ...res.free_delivery }));
      })
      .catch(() => {});
  }, []);

  const saveAll = async () => {
    setSaving(true);
    try {
      await Promise.all([
        api("/api/admin/settings/shipping_rates", { method: "PUT", body: JSON.stringify({ value: rates }) }),
        api("/api/admin/settings/free_delivery", { method: "PUT", body: JSON.stringify({ value: free }) }),
      ]);
      toast.success("Shipping settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="font-display font-bold text-2xl">Shipping Settings</h1>
        <p className="text-sm text-muted-foreground">Configure delivery rates and free delivery thresholds.</p>
      </div>
      <Card className="p-6 border-border space-y-4">
        <h2 className="font-semibold text-base">Delivery Charges</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Inside Dhaka (৳)</Label>
            <Input type="number" value={rates.inside_dhaka} onChange={(e) => setRates({ ...rates, inside_dhaka: Number(e.target.value) })} />
          </div>
          <div className="space-y-1.5">
            <Label>Outside Dhaka (৳)</Label>
            <Input type="number" value={rates.outside_dhaka} onChange={(e) => setRates({ ...rates, outside_dhaka: Number(e.target.value) })} />
          </div>
        </div>
      </Card>
      <Card className="p-6 border-border space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-base">Free Delivery Threshold</h2>
            <p className="text-xs text-muted-foreground">Automatically waive delivery charge above a minimum order total.</p>
          </div>
          <Switch checked={free.enabled} onCheckedChange={(enabled) => setFree({ ...free, enabled })} />
        </div>
        {free.enabled && (
          <div className="space-y-1.5 max-w-xs">
            <Label>Minimum Order Amount (৳)</Label>
            <Input type="number" value={free.min_amount} onChange={(e) => setFree({ ...free, min_amount: Number(e.target.value) })} />
          </div>
        )}
      </Card>
      <Button onClick={saveAll} disabled={saving}>{saving ? "Saving..." : "Save Shipping Settings"}</Button>
    </div>
  );
};

export default AdminShipping;
