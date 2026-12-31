import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Trash2,
  Minus,
  Plus,
  ShoppingCart,
  Tag,
  X,
  CheckCircle,
  MapPin,
  Truck,
} from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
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

const Cart = () => {
  const { items, updateQuantity, removeItem, totalPrice, clearCart } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: user?.full_name || "",
    phone: user?.phone || "",
    email: "",
    address: "",
    city: "Dhaka",
    area: "inside_dhaka",
    notes: "",
  });

  const [shippingRates, setShippingRates] = useState({ inside_dhaka: 70, outside_dhaka: 130 });
  const [freeDelivery, setFreeDelivery] = useState({ enabled: false, min_amount: 3000 });
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [applyingCoupon, setApplyingCoupon] = useState(false);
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
        if (res.shipping_rates) setShippingRates((p) => ({ ...p, ...res.shipping_rates }));
        if (res.free_delivery) setFreeDelivery((p) => ({ ...p, ...res.free_delivery }));
      })
      .catch(() => {});
  }, []);

  const couponDiscount = appliedCoupon?.discount || 0;
  const discountedSubtotal = Math.max(0, totalPrice - couponDiscount);
  const isFree = freeDelivery.enabled && discountedSubtotal >= Number(freeDelivery.min_amount || 0);
  const deliveryCharge = isFree
    ? 0
    : form.area === "outside_dhaka"
    ? Number(shippingRates.outside_dhaka || 130)
    : Number(shippingRates.inside_dhaka || 70);
  const grandTotal = discountedSubtotal + deliveryCharge;

  const { sessionId, markCompleted } = useAbandonedCheckout(form, items, totalPrice, deliveryCharge, grandTotal);

  const handleApplyCoupon = async () => {
    const code = couponCode.trim();
    if (!code) return;
    setApplyingCoupon(true);
    try {
      const res = await api<{ coupon: { code: string }; discount: number }>("/api/coupons/validate", {
        method: "POST",
        body: JSON.stringify({ code, items, subtotal: totalPrice }),
      });
      setAppliedCoupon({ code: res.coupon.code, discount: res.discount });
      toast.success(`Coupon "${res.coupon.code}" applied`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid coupon code");
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      toast.error("Your cart is empty");
      return;
    }
    if (!form.address.trim()) {
      toast.error("Please enter your delivery address");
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
          name: form.name.trim(),
          phone: form.phone.trim(),
          email: null,
          address: form.address.trim(),
          city: form.area === "outside_dhaka" ? (form.city === "Dhaka" ? "Outside Dhaka" : form.city) : "Dhaka",
          area: form.area,
          notes: form.notes.trim(),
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

  const insideRate = Number(shippingRates.inside_dhaka || 70);
  const outsideRate = Number(shippingRates.outside_dhaka || 130);

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-8">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <span className="h-9 w-9 rounded-xl bg-secondary text-primary border border-primary/15 flex items-center justify-center shrink-0">
              <ShoppingCart className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <div>
              <h1 className="font-display font-bold text-2xl text-foreground">Shopping Cart</h1>
              <p className="text-xs text-muted-foreground">Review your items and place your order directly.</p>
            </div>
          </div>
          {items.length > 0 && (
            <Button variant="ghost" size="sm" onClick={clearCart} className="text-muted-foreground hover:text-destructive">
              Clear cart
            </Button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="border border-dashed border-border rounded-2xl p-16 text-center space-y-4">
            <span className="h-16 w-16 rounded-2xl bg-secondary text-primary flex items-center justify-center mx-auto">
              <ShoppingCart className="h-8 w-8" strokeWidth={2} />
            </span>
            <h2 className="font-semibold text-xl">Your cart is empty</h2>
            <p className="text-sm text-muted-foreground">Browse our gadgets and add items to begin your order.</p>
            <Button asChild><Link to="/shop">Continue Shopping</Link></Button>
          </div>
        ) : (
          <form onSubmit={handlePlaceOrder} className="flex flex-col lg:flex-row gap-6 items-start">
            {/* Left Section – Shopping Cart (40% desktop, first on mobile) */}
            <div className="w-full lg:w-[40%] space-y-3 shrink-0">
              {items.map((item) => {
                const lineSubtotal = item.price * item.quantity;
                return (
                  <div
                    key={`${item.id}-${item.color || ""}-${item.size || ""}`}
                    className="flex gap-3 p-3.5 border border-border rounded-xl bg-card shadow-xs"
                  >
                    <Link
                      to={`/product/${item.slug}`}
                      className="h-20 w-20 rounded-lg bg-muted overflow-hidden shrink-0 border border-border/60"
                    >
                      {item.image && (
                        <img
                          src={item.image}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </Link>

                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <Link
                            to={`/product/${item.slug}`}
                            className="font-semibold text-sm text-foreground hover:text-primary line-clamp-2 leading-snug"
                          >
                            {item.name}
                          </Link>
                          {(item.color || item.size) && (
                            <div className="flex flex-wrap gap-1">
                              {item.size && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground border border-primary/20 text-[11px] font-semibold">
                                  Size: {item.size}
                                </span>
                              )}
                              {item.color && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-muted text-foreground border border-border text-[11px] font-medium">
                                  {item.color}
                                </span>
                              )}
                            </div>
                          )}
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            ৳{item.price.toLocaleString()} each
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(item.id, item.color, item.size)}
                          className="text-muted-foreground hover:text-destructive p-1 rounded-md hover:bg-destructive/10 transition-colors shrink-0"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center border border-border rounded-lg overflow-hidden bg-background">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity - 1, item.color, item.size)}
                            className="h-7 w-7 flex items-center justify-center hover:bg-muted transition-colors"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-7 text-center text-xs font-semibold tabular-nums">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity + 1, item.color, item.size)}
                            className="h-7 w-7 flex items-center justify-center hover:bg-muted transition-colors"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        <p className="font-bold text-sm text-primary tabular-nums">
                          ৳{lineSubtotal.toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right Section – Delivery Information & Order Summary (60% desktop, below cart on mobile) */}
            <div className="w-full lg:w-[60%] space-y-4 lg:sticky lg:top-24">
              {/* Compact Customer Information Form in exact required order (NO Email) */}
              <div className="border border-border rounded-xl p-5 bg-card shadow-xs space-y-3">
                <div className="flex items-center gap-2 pb-1">
                  <MapPin className="h-4 w-4 text-primary" />
                  <h2 className="font-display font-bold text-base text-foreground">Delivery Information</h2>
                </div>

                {/* 1. Customer Name & 2. Phone Number */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="cart-name" className="text-xs font-medium">Customer Name</Label>
                    <Input
                      id="cart-name"
                      className="h-9"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Your full name"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="cart-phone" className="text-xs font-medium">Phone Number</Label>
                    <Input
                      id="cart-phone"
                      className="h-9"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="01XXXXXXXXX"
                    />
                  </div>
                </div>

                {/* 3. Customer Address (compact single-line) */}
                <div className="space-y-1">
                  <Label htmlFor="cart-address" className="text-xs font-medium">
                    Customer Address <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="cart-address"
                    className="h-9"
                    required
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="House, road, area, district"
                  />
                </div>

                {/* 4. Delivery Zone (compact side-by-side buttons with radio indicator) */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5 text-primary" />
                    Delivery Zone <span className="text-destructive">*</span>
                  </Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      { id: "inside_dhaka", label: "Inside Dhaka", rate: insideRate },
                      { id: "outside_dhaka", label: "Outside Dhaka", rate: outsideRate },
                    ].map((zone) => {
                      const active = form.area === zone.id;
                      return (
                        <button
                          key={zone.id}
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              area: zone.id,
                              city: zone.id === "inside_dhaka" ? "Dhaka" : form.city === "Dhaka" ? "Outside Dhaka" : form.city,
                            })
                          }
                          aria-pressed={active}
                          className={`flex items-center justify-between gap-4 px-3.5 py-2.5 rounded-lg border transition-all text-sm ${
                            active
                              ? "border-primary bg-primary/8 text-foreground ring-1 ring-primary"
                              : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground"
                          }`}
                        >
                          <span className="flex items-center gap-2 font-medium whitespace-nowrap">
                            <span
                              className={`h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                active ? "border-primary" : "border-muted-foreground/40"
                              }`}
                            >
                              {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                            </span>
                            {zone.label}
                          </span>
                          <span className={`font-bold tabular-nums whitespace-nowrap ${active ? "text-primary" : "text-foreground"}`}>
                            ৳{zone.rate.toLocaleString()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 5. Order Note (~50% reduced compact height) */}
                <div className="space-y-1">
                  <Label htmlFor="cart-note" className="text-xs font-medium">Order Note</Label>
                  <Textarea
                    id="cart-note"
                    rows={1}
                    className="min-h-[38px] py-2 resize-y text-sm"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Delivery instructions or preferred timing"
                  />
                </div>
              </div>

              {/* Dynamic Order Summary */}
              <div className="border border-border rounded-xl p-5 bg-card shadow-xs space-y-3.5">
                <h2 className="font-display font-bold text-base text-foreground">Order Summary</h2>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      placeholder="Coupon code"
                      className="pl-8 h-9 uppercase"
                    />
                  </div>
                  <Button type="button" variant="outline" size="sm" className="h-9 px-4" onClick={handleApplyCoupon} disabled={applyingCoupon}>
                    {applyingCoupon ? "..." : "Apply"}
                  </Button>
                </div>

                {appliedCoupon && (
                  <div className="flex items-center justify-between text-xs bg-secondary text-secondary-foreground border border-primary/20 px-3 py-1.5 rounded-lg">
                    <span className="font-semibold">
                      {appliedCoupon.code} applied (−৳{appliedCoupon.discount.toLocaleString()})
                    </span>
                    <button
                      type="button"
                      onClick={() => { setAppliedCoupon(null); setCouponCode(""); }}
                      aria-label="Remove coupon"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <div className="space-y-1.5 text-sm tabular-nums border-t border-border pt-3">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Product Subtotal</span>
                    <span className="font-semibold text-foreground">৳{totalPrice.toLocaleString()}</span>
                  </div>
                  {couponDiscount > 0 && (
                    <div className="flex justify-between text-success">
                      <span>Discount</span>
                      <span className="font-semibold">−৳{couponDiscount.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Delivery ({form.area === "outside_dhaka" ? "Outside Dhaka" : "Inside Dhaka"})
                    </span>
                    <span className="font-semibold text-foreground">
                      {isFree ? "Free" : `৳${deliveryCharge.toLocaleString()}`}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-lg border-t border-border pt-2.5">
                    <span>Total Payable</span>
                    <span className="text-primary">৳{grandTotal.toLocaleString()}</span>
                  </div>
                </div>

                <Button type="submit" size="lg" className="w-full gap-2 font-semibold bg-primary hover:bg-accent text-primary-foreground" disabled={submitting}>
                  <CheckCircle className="h-4 w-4" />
                  {submitting ? "Placing Order..." : "Place Order"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </main>
      <Footer />
      <LiveChat />
    </div>
  );
};

export default Cart;
