import { useState } from "react";
import { Download, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { toast } from "sonner";

function csvCell(value: unknown): string {
  const raw = String(value ?? "");
  // Prevent CSV formula injection in spreadsheet apps
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function inDateRange(isoDate: string | undefined, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!isoDate) return false;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return false;
  const day = d.toISOString().slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

const AdminReports = () => {
  const [profitRange, setProfitRange] = useState({ from: "", to: "" });
  const [salesRange, setSalesRange] = useState({ from: "", to: "" });
  const [orderRange, setOrderRange] = useState({ from: "", to: "" });
  const [busy, setBusy] = useState<string | null>(null);

  const exportProfitReport = async () => {
    setBusy("profit");
    try {
      const [orders, products] = await Promise.all([
        api<any[]>("/api/admin/orders"),
        api<any[]>("/api/admin/products"),
      ]);
      const costById = new Map<string, number>();
      const costBySlug = new Map<string, number>();
      for (const p of Array.isArray(products) ? products : []) {
        const cost = Number(p.purchase_price || 0);
        if (p.id) costById.set(String(p.id), cost);
        if (p.slug) costBySlug.set(String(p.slug), cost);
      }

      const filtered = (Array.isArray(orders) ? orders : []).filter(
        (o) => !o.trashed_at && inDateRange(o.created_at, profitRange.from, profitRange.to)
      );

      let totalRevenue = 0;
      let totalCost = 0;
      let totalProfit = 0;
      const lines = [
        ["Order Number", "Date", "Product", "SKU/Variant", "Qty", "Purchase Price", "Sale Price", "Line Cost", "Line Revenue", "Line Profit"].join(","),
      ];

      for (const o of filtered) {
        const dateStr = o.created_at ? new Date(o.created_at).toLocaleDateString() : "";
        const items = Array.isArray(o.items) ? o.items : [];
        for (const it of items) {
          const qty = Number(it.quantity || 1);
          const salePrice = Number(it.price || 0);
          const purchasePrice =
            costById.get(String(it.product_id || it.id || "")) ??
            costBySlug.get(String(it.slug || "")) ??
            0;
          const lineCost = purchasePrice * qty;
          const lineRevenue = salePrice * qty;
          const lineProfit = lineRevenue - lineCost;
          totalCost += lineCost;
          totalRevenue += lineRevenue;
          totalProfit += lineProfit;
          const variant = [it.size ? `Size ${it.size}` : "", it.color || ""].filter(Boolean).join(" / ");
          lines.push(
            [
              csvCell(o.order_number),
              csvCell(dateStr),
              csvCell(it.name),
              csvCell(variant),
              qty,
              purchasePrice.toFixed(2),
              salePrice.toFixed(2),
              lineCost.toFixed(2),
              lineRevenue.toFixed(2),
              lineProfit.toFixed(2),
            ].join(",")
          );
        }
      }

      lines.push("");
      lines.push(
        ["TOTAL", "", "", "", "", "", "", totalCost.toFixed(2), totalRevenue.toFixed(2), totalProfit.toFixed(2)].join(",")
      );

      downloadCsv("prime-cart-profit-report.csv", lines.join("\n"));
      toast.success(`Profit report exported (${filtered.length} order(s))`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export profit report");
    } finally {
      setBusy(null);
    }
  };

  const exportSalesReport = async () => {
    setBusy("sales");
    try {
      const orders = await api<any[]>("/api/admin/orders");
      const filtered = (Array.isArray(orders) ? orders : []).filter(
        (o) => !o.trashed_at && inDateRange(o.created_at, salesRange.from, salesRange.to)
      );

      let sumSubtotal = 0;
      let sumDelivery = 0;
      let sumDiscount = 0;
      let sumTotal = 0;

      const lines = [
        ["Order Number", "Date", "Customer", "Phone", "Subtotal", "Delivery Charge", "Discount", "Total", "Status"].join(","),
      ];

      for (const o of filtered) {
        const subtotal = Number(o.subtotal || 0);
        const delivery = Number(o.delivery_charge || 0);
        const discount = Number(o.discount_amount || 0);
        const total = Number(o.total || 0);
        sumSubtotal += subtotal;
        sumDelivery += delivery;
        sumDiscount += discount;
        sumTotal += total;
        lines.push(
          [
            csvCell(o.order_number),
            csvCell(o.created_at ? new Date(o.created_at).toLocaleDateString() : ""),
            csvCell(o.shipping_address?.name || "Guest"),
            csvCell(o.guest_phone || o.shipping_address?.phone || ""),
            subtotal.toFixed(2),
            delivery.toFixed(2),
            discount.toFixed(2),
            total.toFixed(2),
            csvCell(o.order_status),
          ].join(",")
        );
      }

      lines.push("");
      lines.push(
        ["SUMMARY", "", `${filtered.length} orders`, "", sumSubtotal.toFixed(2), sumDelivery.toFixed(2), sumDiscount.toFixed(2), sumTotal.toFixed(2), ""].join(",")
      );

      downloadCsv("prime-cart-sales-report.csv", lines.join("\n"));
      toast.success(`Sales report exported (${filtered.length} order(s))`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export sales report");
    } finally {
      setBusy(null);
    }
  };

  const exportOrderReport = async () => {
    setBusy("orders");
    try {
      const orders = await api<any[]>("/api/admin/orders");
      const filtered = (Array.isArray(orders) ? orders : []).filter(
        (o) => !o.trashed_at && inDateRange(o.created_at, orderRange.from, orderRange.to)
      );

      const statusCounts = new Map<string, number>();
      const lines = [
        ["Order Number", "Date", "Customer", "Phone", "Order Status", "Delivery Provider", "Tracking Code", "Total"].join(","),
      ];

      for (const o of filtered) {
        const status = String(o.order_status || "pending");
        statusCounts.set(status, (statusCounts.get(status) || 0) + 1);
        lines.push(
          [
            csvCell(o.order_number),
            csvCell(o.created_at ? new Date(o.created_at).toLocaleDateString() : ""),
            csvCell(o.shipping_address?.name || "Guest"),
            csvCell(o.guest_phone || o.shipping_address?.phone || ""),
            csvCell(status),
            csvCell(o.courier_provider_name || ""),
            csvCell(o.tracking_code || ""),
            Number(o.total || 0).toFixed(2),
          ].join(",")
        );
      }

      lines.push("");
      lines.push("Status Breakdown,Count");
      for (const [st, count] of statusCounts.entries()) {
        lines.push(`${csvCell(st)},${count}`);
      }

      downloadCsv("prime-cart-order-report.csv", lines.join("\n"));
      toast.success(`Order report exported (${filtered.length} order(s))`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export order report");
    } finally {
      setBusy(null);
    }
  };

  const exportInventory = async () => {
    setBusy("inventory");
    try {
      const products = await api<any[]>("/api/admin/products");
      const lines = ["Name,SKU,Price,Purchase Price,Stock,In Stock,Featured"];
      for (const p of Array.isArray(products) ? products : []) {
        lines.push(
          [csvCell(p.name), csvCell(p.sku || ""), p.price, p.purchase_price || 0, p.stock_quantity, p.in_stock, p.featured].join(",")
        );
      }
      downloadCsv("prime-cart-inventory-report.csv", lines.join("\n"));
      toast.success("Inventory report downloaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export inventory report");
    } finally {
      setBusy(null);
    }
  };

  const exportCustomers = async () => {
    setBusy("customers");
    try {
      const customers = await api<any[]>("/api/admin/customers");
      const lines = ["Name,Email,Phone,Roles,Joined"];
      for (const c of Array.isArray(customers) ? customers : []) {
        lines.push(
          [
            csvCell(c.full_name || ""),
            csvCell(c.email),
            csvCell(c.phone || ""),
            csvCell((c.roles || []).join(" ")),
            csvCell(c.created_at ? new Date(c.created_at).toLocaleDateString() : ""),
          ].join(",")
        );
      }
      downloadCsv("prime-cart-customers-report.csv", lines.join("\n"));
      toast.success("Customers report downloaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export customers report");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Reports</h1>

      {/* Featured Full-Width Profit Report Card (Matches Reference Screenshot) */}
      <Card className="p-6 rounded-2xl border border-primary/20 bg-primary/[0.045] shadow-xs space-y-5">
        <div className="flex items-start gap-3.5">
          <span className="h-10 w-10 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
            <TrendingUp className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <div className="space-y-0.5">
            <h2 className="font-display font-bold text-base text-foreground">Profit Report</h2>
            <p className="text-sm text-muted-foreground">
              Calculates profit per order line using each product&apos;s purchase price vs sale price for the selected date range.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="space-y-1.5">
            <Label htmlFor="profit-from" className="text-sm font-medium text-foreground">From Date</Label>
            <Input
              id="profit-from"
              type="date"
              value={profitRange.from}
              onChange={(e) => setProfitRange((p) => ({ ...p, from: e.target.value }))}
              className="h-11 bg-white border-border rounded-lg"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profit-to" className="text-sm font-medium text-foreground">To Date</Label>
            <Input
              id="profit-to"
              type="date"
              value={profitRange.to}
              onChange={(e) => setProfitRange((p) => ({ ...p, to: e.target.value }))}
              className="h-11 bg-white border-border rounded-lg"
            />
          </div>
          <Button
            onClick={exportProfitReport}
            disabled={busy === "profit"}
            className="h-11 w-full rounded-lg bg-primary hover:bg-accent text-primary-foreground font-semibold gap-2 shadow-sm"
          >
            <Download className="h-4 w-4" />
            {busy === "profit" ? "Generating..." : "Download Profit Report"}
          </Button>
        </div>
      </Card>

      {/* Two-Column Sales & Order Reports (Matches Reference Screenshot) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 rounded-2xl border-border bg-card shadow-xs space-y-5">
          <div className="space-y-1.5">
            <h2 className="font-display font-bold text-lg text-foreground">Sales Report</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Detailed sales for the selected date range with subtotal, delivery and total summary.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="sales-from" className="text-sm font-medium text-foreground">From Date</Label>
              <Input
                id="sales-from"
                type="date"
                value={salesRange.from}
                onChange={(e) => setSalesRange((p) => ({ ...p, from: e.target.value }))}
                className="h-10 bg-background border-border rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sales-to" className="text-sm font-medium text-foreground">To Date</Label>
              <Input
                id="sales-to"
                type="date"
                value={salesRange.to}
                onChange={(e) => setSalesRange((p) => ({ ...p, to: e.target.value }))}
                className="h-10 bg-background border-border rounded-lg"
              />
            </div>
          </div>

          <Button
            variant="outline"
            onClick={exportSalesReport}
            disabled={busy === "sales"}
            className="gap-2 rounded-lg h-10 px-5 font-medium"
          >
            <Download className="h-4 w-4" />
            {busy === "sales" ? "Downloading..." : "Download CSV"}
          </Button>
        </Card>

        <Card className="p-6 rounded-2xl border-border bg-card shadow-xs space-y-5">
          <div className="space-y-1.5">
            <h2 className="font-display font-bold text-lg text-foreground">Order Report</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Orders within the date range with status breakdown and counts.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="order-from" className="text-sm font-medium text-foreground">From Date</Label>
              <Input
                id="order-from"
                type="date"
                value={orderRange.from}
                onChange={(e) => setOrderRange((p) => ({ ...p, from: e.target.value }))}
                className="h-10 bg-background border-border rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="order-to" className="text-sm font-medium text-foreground">To Date</Label>
              <Input
                id="order-to"
                type="date"
                value={orderRange.to}
                onChange={(e) => setOrderRange((p) => ({ ...p, to: e.target.value }))}
                className="h-10 bg-background border-border rounded-lg"
              />
            </div>
          </div>

          <Button
            variant="outline"
            onClick={exportOrderReport}
            disabled={busy === "orders"}
            className="gap-2 rounded-lg h-10 px-5 font-medium"
          >
            <Download className="h-4 w-4" />
            {busy === "orders" ? "Downloading..." : "Download CSV"}
          </Button>
        </Card>
      </div>

      {/* Preserved Additional Exports */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="p-4 rounded-xl border-border bg-card flex items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-sm text-foreground">Inventory Report</p>
            <p className="text-xs text-muted-foreground">Catalog pricing, purchase cost, and stock levels.</p>
          </div>
          <Button variant="outline" size="sm" onClick={exportInventory} disabled={busy === "inventory"} className="gap-1.5 shrink-0">
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
        </Card>
        <Card className="p-4 rounded-xl border-border bg-card flex items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-sm text-foreground">Customers Report</p>
            <p className="text-xs text-muted-foreground">Registered customer directory and contact details.</p>
          </div>
          <Button variant="outline" size="sm" onClick={exportCustomers} disabled={busy === "customers"} className="gap-1.5 shrink-0">
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
        </Card>
      </div>
    </div>
  );
};

export default AdminReports;
