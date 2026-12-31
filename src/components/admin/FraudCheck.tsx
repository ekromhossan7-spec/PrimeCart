import { ShieldCheck, AlertTriangle } from "lucide-react";

interface Signal {
  label: string;
  value: string;
  severity: "low" | "medium" | "high";
}

function analyzeOrderRisk(order: any, allOrders: any[]): { score: number; signals: Signal[] } {
  const signals: Signal[] = [];
  let score = 0;

  const phone = String(order.guest_phone || order.shipping_address?.phone || "").trim();
  const digits = phone.replace(/\D/g, "");

  if (digits.length < 10) {
    score += 35;
    signals.push({ label: "Phone Format", value: "Short or invalid number", severity: "high" });
  }

  if (phone) {
    const repeats = allOrders.filter(
      (o) => o.id !== order.id && String(o.guest_phone || o.shipping_address?.phone || "").trim() === phone
    );
    const cancelledCount = repeats.filter((o) => o.order_status === "cancelled").length;
    if (cancelledCount >= 2) {
      score += 40;
      signals.push({ label: "Prior Cancellations", value: `${cancelledCount} cancelled`, severity: "high" });
    } else if (repeats.length >= 3) {
      score += 15;
      signals.push({ label: "Repeat Orders", value: `${repeats.length} previous`, severity: "low" });
    }
  }

  const address = String(order.shipping_address?.address || "").trim();
  if (address.length < 10) {
    score += 20;
    signals.push({ label: "Short Address", value: "Needs verification", severity: "medium" });
  }

  return { score: Math.min(100, score), signals };
}

export const FraudBadge = ({ order, allOrders }: { order: any; allOrders: any[] }) => {
  const { score } = analyzeOrderRisk(order, allOrders);
  if (score >= 50) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-destructive">
        <AlertTriangle className="h-3.5 w-3.5" /> High Risk
      </span>
    );
  }
  if (score >= 20) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600">
        <AlertTriangle className="h-3.5 w-3.5" /> Check
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
      <ShieldCheck className="h-3.5 w-3.5" /> Clean
    </span>
  );
};

export const FraudDetail = ({ order, allOrders }: { order: any; allOrders: any[] }) => {
  const { signals } = analyzeOrderRisk(order, allOrders);
  if (signals.length === 0) return null;
  return (
    <div className="space-y-1 text-xs">
      {signals.map((s) => (
        <div key={s.label} className="flex justify-between gap-2 text-muted-foreground">
          <span>{s.label}</span>
          <span className="font-medium text-foreground">{s.value}</span>
        </div>
      ))}
    </div>
  );
};
