import { useEffect, useRef, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { CheckCircle, Tag, X } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/contexts/AuthContext";
import { useAbandonedCheckout } from "@/hooks/use-abandoned-checkout";
import { api } from "@/lib/api";
import { buildOrderAttribution, trackEvent } from "@/lib/tracking";
import { toast } from "sonner";

const Checkout = () => {
  const { items, totalPrice, clearCart } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: user?.full_name || "",
    phone: user?.phone || "",
    email: user?.email || "",
    address: "",
    city: "Dhaka",
    area: "inside_dhaka",
    notes: "",
  });

  const [shippingRates, setShippingRates] = useState({ inside_dhaka: 70, outside_dhaka: 130 });
  const [freeDelivery, setFreeDelivery] = useState({ enabled: false, min_amount: 3000 });
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const checkoutTrackedRef = useRef(false);
  useEffect(() => {
    if (items.length > 0 && !checkoutTrackedRef.current) {
      checkoutTrackedRef.current = true;
      trackEvent("initiate_checkout", {
        value: totalPrice,
        numItems: items.reduce((s, i) => s + i.quantity, 0),
        contentIds: items.map((i) => i.id),
      });
    }
  }, [items, totalPrice]);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=shipping_rates,free_delivery")
      .then((res) => {
        if (res.shipping_rates) setShippingRates({ ...shippingRates, ...res.shipping_rates });
        if (res.free_delivery) setFreeDelivery({ ...freeDelivery, ...res.free_delivery });
      })
      .catch(() => {});
  }, []);

  const couponDiscount = appliedCoupon?.discount || 0;
  const discountedSubtotal = Math.max(0, totalPrice - couponDiscount);
  const isFree = freeDelivery.enabled && discountedSubtotal >= Number(freeDelivery.min_amount || 0);
  const deliveryCharge = isFree ? 0 : form.area === "outside_dhaka" ? shippingRates.outside_dhaka : shippingRates.inside_dhaka;
  const grandTotal = discountedSubtotal + deliveryCharge;

  const { sessionId, markCompleted } = useAbandonedCheckout(form, items, totalPrice, deliveryCharge, grandTotal);

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return;
    try {
      const res = await api<{ coupon: { code: string }; discount: number }>("/api/coupons/validate", {
        method: "POST",
        body: JSON.stringify({ code: couponCode.trim(), items, subtotal: totalPrice }),
      });
      setAppliedCoupon({ code: res.coupon.code, discount: res.discount });
      toast.success(`Coupon "${res.coupon.code}" applied`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid coupon code");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      toast.error("Your cart is empty");
      return;
    }
    if (!form.name.trim() || !form.phone.trim() || !form.address.trim()) {
      toast.error("Please fill in your name, phone number, and delivery address");
      return;
    }
    setSubmitting(true);
    const numItems = items.reduce((sum, i) => sum + i.quantity, 0);
    trackEvent("add_payment_info", {
      value: totalPrice,
      numItems,
      contentIds: items.map((i) => i.id),
    });
    const attribution = buildOrderAttribution();
    try {
      const order = await api<{ order_number: string }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          coupon_code: appliedCoupon?.code || null,
          session_id: sessionId,
          ...attribution,
          items: items.map((i) => ({
            id: i.id,
            product_id: i.id,
            name: i.name,
            slug: i.slug,
            price: i.price,
            quantity: i.quantity,
            image: i.image,
            color: i.color || null,
            size: i.size || null,
          })),
        }),
      });
      markCompleted();
      clearCart();
      navigate(`/order-success?order=${encodeURIComponent(order.order_number)}`, { state: { order } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not place order");
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="min-h-screen flex flex-col bg-transparent">
        <TopBar /><Header />
        <main className="flex-1 container mx-auto px-4 py-20 text-center space-y-4">
          <h1 className="font-display font-bold text-2xl">Your cart is empty</h1>
          <Button asChild><Link to="/shop">Browse Gadgets</Link></Button>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-10">
        <h1 className="font-display font-bold text-3xl text-foreground mb-8">Complete Your Order</h1>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          <div className="lg:col-span-2 border border-border rounded-2xl p-6 bg-card space-y-5">
            <h2 className="font-display font-bold text-lg text-foreground">Delivery Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Full Name *</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your full name" required />
              </div>
              <div className="space-y-1.5">
                <Label>Phone Number *</Label>
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="01XXXXXXXXX" required />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Email (optional)</Label>
                <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Street Address *</Label>
                <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="House, road, area" required />
              </div>
              <div className="space-y-1.5">
                <Label>City</Label>
                <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Dhaka" />
              </div>
              <div className="space-y-1.5">
                <Label>Delivery Zone</Label>
                <select
                  value={form.area}
                  onChange={(e) => setForm({ ...form, area: e.target.value })}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="inside_dhaka">Inside Dhaka (৳{shippingRates.inside_dhaka})</option>
                  <option value="outside_dhaka">Outside Dhaka (৳{shippingRates.outside_dhaka})</option>
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Order Notes (optional)</Label>
                <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} placeholder="Delivery instructions or preferences..." />
              </div>
            </div>
          </div>

          <div className="border border-border rounded-2xl p-6 bg-card space-y-5">
            <h2 className="font-display font-bold text-lg text-foreground">Order Summary</h2>
            <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
              {items.map((item) => (
                <div key={`${item.id}-${item.color}-${item.size}`} className="flex justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{item.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Qty {item.quantity}{item.color ? ` · ${item.color}` : ""}{item.size ? ` · ${item.size}` : ""}
                    </p>
                  </div>
                  <span className="font-medium tabular-nums shrink-0">৳{(item.price * item.quantity).toLocaleString()}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-border pt-4 space-y-2">
              {appliedCoupon ? (
                <div className="flex items-center justify-between text-xs bg-secondary px-3 py-2 rounded-lg">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                    <Tag className="h-3.5 w-3.5" /> {appliedCoupon.code} (-৳{appliedCoupon.discount.toLocaleString()})
                  </span>
                  <button type="button" onClick={() => { setAppliedCoupon(null); setCouponCode(""); }} aria-label="Remove coupon">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Input value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="Coupon code" className="uppercase" />
                  <Button type="button" variant="outline" onClick={handleApplyCoupon}>Apply</Button>
                </div>
              )}
            </div>

            <div className="border-t border-border pt-4 space-y-2 text-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span>৳{totalPrice.toLocaleString()}</span>
              </div>
              {couponDiscount > 0 && (
                <div className="flex justify-between text-success">
                  <span>Discount</span>
                  <span>-৳{couponDiscount.toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Delivery</span>
                <span>{isFree ? "Free" : `৳${deliveryCharge.toLocaleString()}`}</span>
              </div>
              <div className="flex justify-between font-bold text-base pt-2 border-t border-border">
                <span>Total</span>
                <span className="text-primary">৳{grandTotal.toLocaleString()}</span>
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full gap-2" disabled={submitting}>
              <CheckCircle className="h-4 w-4" />
              {submitting ? "Placing Order..." : "Place Order"}
            </Button>
            <p className="text-xs text-muted-foreground text-center">
              Your order is submitted directly for confirmation and delivery scheduling.
            </p>
          </div>
        </form>
      </main>
      <Footer />
    </div>
  );
};

export default Checkout;
