import { useEffect, useState } from "react";
import { Truck, ShieldCheck, Headphones, Check, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

interface ComparisonItem {
  feature: string;
  us: boolean;
  others: boolean;
}

interface KeyPoint {
  title: string;
  description: string;
}

const DEFAULT_COMPARISON: ComparisonItem[] = [
  { feature: "Original Verified Gadgets", us: true, others: false },
  { feature: "Fast Nationwide Delivery", us: true, others: true },
  { feature: "Live Order Tracking", us: true, others: false },
  { feature: "Real-Time Live Chat Support", us: true, others: false },
];

const DEFAULT_POINTS: KeyPoint[] = [
  { title: "Fast Delivery", description: "Reliable dispatch across Dhaka and nationwide courier coverage." },
  { title: "Verified Quality", description: "Every gadget is inspected before leaving our warehouse." },
  { title: "Direct Support", description: "Chat directly with our team anytime for setup or order help." },
];

const ICONS = [Truck, ShieldCheck, Headphones];

const WhyChooseUs = () => {
  const [comparison, setComparison] = useState<ComparisonItem[]>(DEFAULT_COMPARISON);
  const [points, setPoints] = useState<KeyPoint[]>(DEFAULT_POINTS);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=comparison_items,key_points")
      .then((res) => {
        if (Array.isArray(res.comparison_items) && res.comparison_items.length > 0) {
          setComparison(res.comparison_items);
        }
        if (Array.isArray(res.key_points) && res.key_points.length > 0) {
          setPoints(res.key_points);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <section className="container mx-auto px-4 py-8 sm:py-10 space-y-10 sm:space-y-12">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {points.slice(0, 3).map((point, idx) => {
          const Icon = ICONS[idx % ICONS.length];
          return (
            <Card key={point.title} className="border-border">
              <CardContent className="p-6 space-y-3">
                <div className="h-10 w-10 rounded-lg bg-secondary text-primary flex items-center justify-center">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="font-display font-bold text-lg text-foreground">{point.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{point.description}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="max-w-3xl mx-auto">
        <div className="text-center mb-6">
          <h2 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Why Shop With Us</h2>
        </div>
        <div className="rounded-2xl border border-border overflow-hidden bg-card">
          <div className="grid grid-cols-3 bg-muted/60 px-5 py-3 text-xs font-semibold text-foreground">
            <span>Feature</span>
            <span className="text-center text-primary">Prime Cart</span>
            <span className="text-center text-muted-foreground">Others</span>
          </div>
          {comparison.map((row) => (
            <div key={row.feature} className="grid grid-cols-3 px-5 py-3.5 border-t border-border items-center text-sm">
              <span className="text-foreground">{row.feature}</span>
              <span className="flex justify-center">
                {row.us ? <Check className="h-4 w-4 text-success" /> : <X className="h-4 w-4 text-muted-foreground" />}
              </span>
              <span className="flex justify-center">
                {row.others ? <Check className="h-4 w-4 text-success" /> : <X className="h-4 w-4 text-muted-foreground" />}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default WhyChooseUs;
