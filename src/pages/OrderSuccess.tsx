import { useEffect, useState } from "react";
import { useSearchParams, useLocation, Link } from "react-router-dom";
import { CheckCircle, Package, MapPin, Phone } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { trackEvent } from "@/lib/tracking";

interface OrderRecord {
  order_number: string;
  order_status: string;
  subtotal: number;
  delivery_charge: number;
  discount_amount?: number;
  total: number;
  guest_phone?: string | null;
  meta_event_id?: string | null;
  landing_page_id?: string | null;
  shipping_address?: { name?: string; phone?: string; address?: string; city?: string };
  items?: Array<{ id?: string; product_id?: string; name: string; quantity: number; price: number; color?: string; size?: string }>;
}

const OrderSuccess = () => {
  const [params] = useSearchParams();
  const location = useLocation();
  const orderParam = params.get("order") || "";
  const stateOrder = (location.state as { order?: OrderRecord } | null)?.order;
  const [order, setOrder] = useState<OrderRecord | null>(stateOrder || null);

  useEffect(() => {
    if (!order && orderParam) {
      api<OrderRecord[]>(`/api/orders/lookup?order=${encodeURIComponent(orderParam)}`)
        .then((res) => { if (res[0]) setOrder(res[0]); })
        .catch(() => {});
    }
  }, [orderParam, order]);

  useEffect(() => {
    if (!order?.order_number) return;
    const guardKey = `pc_purchase_fired_${order.order_number}`;
    try {
      if (sessionStorage.getItem(guardKey)) return;
      sessionStorage.setItem(guardKey, "1");
    } catch {
      // continue if sessionStorage unavailable
    }
    const contentIds = (order.items || [])
      .map((i) => String(i.product_id || i.id || ""))
      .filter(Boolean);
    const numItems = (order.items || []).reduce((s, i) => s + Number(i.quantity || 1), 0);
    trackEvent("purchase", {
      eventId: order.meta_event_id || undefined,
      landingPageId: order.landing_page_id || null,
      orderId: order.order_number,
      value: Number(order.total || 0),
      contentIds,
      numItems,
      skipServer: true, // already recorded authoritatively by POST /api/orders
    });
  }, [order]);

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-12 max-w-2xl">
        <div className="border border-border rounded-2xl p-8 bg-card space-y-6">
          <div className="text-center space-y-2">
            <div className="h-14 w-14 rounded-full bg-success/15 text-success flex items-center justify-center mx-auto">
              <CheckCircle className="h-8 w-8" />
            </div>
            <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Order Submitted</h1>
            <p className="text-sm text-muted-foreground">
              Thank you! Your order has been received and is awaiting confirmation.
            </p>
            {(order?.order_number || orderParam) && (
              <p className="text-sm font-semibold text-primary tabular-nums pt-1">
                Order Number: {order?.order_number || orderParam}
              </p>
            )}
          </div>

          {order && (
            <>
              <div className="border-t border-border pt-5 space-y-2 text-sm">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <MapPin className="h-4 w-4 text-primary" /> Delivery Information
                </div>
                <p className="text-foreground">{order.shipping_address?.name}</p>
                <p className="text-muted-foreground">{order.shipping_address?.address}, {order.shipping_address?.city}</p>
                <p className="text-muted-foreground inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" /> {order.guest_phone || order.shipping_address?.phone}
                </p>
              </div>

              <div className="border-t border-border pt-5 space-y-3 text-sm">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <Package className="h-4 w-4 text-primary" /> Items Ordered
                </div>
                {(order.items || []).map((item, i) => (
                  <div key={i} className="flex justify-between gap-2 tabular-nums">
                    <span className="text-muted-foreground">
                      {item.name} × {item.quantity}
                    </span>
                    <span className="font-medium text-foreground">৳{(item.price * item.quantity).toLocaleString()}</span>
                  </div>
                ))}
                <div className="border-t border-border pt-3 space-y-1.5 tabular-nums">
                  <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>৳{Number(order.subtotal).toLocaleString()}</span></div>
                  {Number(order.discount_amount || 0) > 0 && (
                    <div className="flex justify-between text-success"><span>Discount</span><span>-৳{Number(order.discount_amount).toLocaleString()}</span></div>
                  )}
                  <div className="flex justify-between text-muted-foreground"><span>Delivery</span><span>৳{Number(order.delivery_charge).toLocaleString()}</span></div>
                  <div className="flex justify-between font-bold text-base pt-2 border-t border-border"><span>Total</span><span className="text-primary">৳{Number(order.total).toLocaleString()}</span></div>
                </div>
              </div>
            </>
          )}

          <div className="flex flex-wrap gap-3 justify-center pt-2">
            <Button asChild><Link to={`/track-order?order=${encodeURIComponent(order?.order_number || orderParam)}`}>Track Order</Link></Button>
            <Button asChild variant="outline"><Link to="/shop">Continue Shopping</Link></Button>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default OrderSuccess;
