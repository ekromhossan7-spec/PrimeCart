import { RefreshCw, CheckCircle, Headphones } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";

const POINTS = [
  { icon: RefreshCw, title: "7-Day Product Replacement", desc: "If an item arrives damaged or defective, request a product replacement within 7 days of delivery." },
  { icon: CheckCircle, title: "Original Packaging", desc: "Keep the item, accessories, and original packaging intact when reporting a product issue." },
  { icon: Headphones, title: "Direct Support Review", desc: "Share your order number via Live Chat or phone and our team will arrange the exchange promptly." },
];

const ReturnPolicy = () => (
  <div className="min-h-screen flex flex-col bg-transparent">
    <TopBar /><Header />
    <main className="flex-1 container mx-auto px-4 py-14 max-w-4xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display font-bold text-3xl sm:text-4xl text-foreground">Replacement Policy</h1>
        <p className="text-muted-foreground">How we handle damaged, missing, or defective product exchanges.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {POINTS.map((p) => (
          <div key={p.title} className="p-6 border border-border rounded-2xl bg-card space-y-3">
            <p.icon className="h-5 w-5 text-primary" />
            <h2 className="font-semibold text-base text-foreground">{p.title}</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">{p.desc}</p>
          </div>
        ))}
      </div>
    </main>
    <Footer /><LiveChat />
  </div>
);

export default ReturnPolicy;
