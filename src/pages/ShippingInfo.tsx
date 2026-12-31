import { Truck, Clock, MapPin, PackageCheck } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";

const ITEMS = [
  { icon: Truck, title: "Inside Dhaka", desc: "Express delivery typically completed within 24–48 hours of order confirmation." },
  { icon: MapPin, title: "Nationwide Courier", desc: "Reliable delivery across Bangladesh within 2–4 business days via our courier partners." },
  { icon: Clock, title: "Same-Day Dispatch", desc: "Orders confirmed early in the day are packed and scheduled for dispatch promptly." },
  { icon: PackageCheck, title: "Order Tracking", desc: "Every dispatched shipment includes tracking status accessible right from our Track Order page." },
];

const ShippingInfo = () => (
  <div className="min-h-screen flex flex-col bg-transparent">
    <TopBar /><Header />
    <main className="flex-1 container mx-auto px-4 py-14 max-w-4xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display font-bold text-3xl sm:text-4xl text-foreground">Shipping Information</h1>
        <p className="text-muted-foreground">Delivery zones, timelines, and order tracking details.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {ITEMS.map((item) => (
          <div key={item.title} className="flex gap-4 p-6 border border-border rounded-2xl bg-card">
            <item.icon className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="font-semibold text-base text-foreground">{item.title}</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">{item.desc}</p>
            </div>
          </div>
        ))}
      </div>
    </main>
    <Footer /><LiveChat />
  </div>
);

export default ShippingInfo;
