import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import {
  ShoppingCart,
  CheckCircle2,
  Clock,
  TrendingUp,
  AlertTriangle,
  Wallet,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { useTheme } from "@/contexts/ThemeContext";
import { api } from "@/lib/api";

type RangeFilter = "7d" | "30d" | "all";

const AdminRecoveryAnalytics = () => {
  const { brandColor } = useTheme();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<RangeFilter>("30d");

  useEffect(() => {
    setLoading(true);
    api<any[]>("/api/admin/abandoned-checkouts")
      .then((res) => setRows(Array.isArray(res) ? res : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    if (range === "all") return rows;
    const days = range === "7d" ? 7 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return rows.filter((r) => {
      const t = new Date(r.created_at || r.updated_at || 0).getTime();
      return !Number.isNaN(t) && t >= cutoff;
    });
  }, [rows, range]);

  const metrics = useMemo(() => {
    const total = filtered.length;
    const recoveredList = filtered.filter((r) => r.status === "recovered");
    const pendingList = filtered.filter((r) => r.status !== "recovered");
    const recoveryRate = total > 0 ? Math.round((recoveredList.length / total) * 1000) / 10 : 0;
    const recoveredRevenue = recoveredList.reduce((s, r) => s + Number(r.total || 0), 0);
    const lostRevenue = pendingList.reduce((s, r) => s + Number(r.total || 0), 0);
    return {
      total,
      recoveredCount: recoveredList.length,
      pendingCount: pendingList.length,
      recoveryRate,
      recoveredRevenue,
      lostRevenue,
    };
  }, [filtered]);

  const dailyTrend = useMemo(() => {
    const buckets = new Map<string, { date: string; recovered: number; pending: number; revenue: number }>();
    for (const r of filtered) {
      const raw = r.created_at || r.updated_at;
      const d = raw ? new Date(raw) : null;
      if (!d || Number.isNaN(d.getTime())) continue;
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const cur = buckets.get(key) || { date: label, recovered: 0, pending: 0, revenue: 0 };
      if (r.status === "recovered") {
        cur.recovered += 1;
        cur.revenue += Number(r.total || 0);
      } else {
        cur.pending += 1;
      }
      buckets.set(key, cur);
    }
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [filtered]);

  const statusData = useMemo(
    () => [
      { name: "Recovered", value: metrics.recoveredCount, color: "#16a34a" },
      { name: "Pending Recovery", value: metrics.pendingCount, color: brandColor },
    ],
    [metrics.recoveredCount, metrics.pendingCount, brandColor]
  );

  const revenueData = useMemo(
    () => [
      { name: "Recovered Revenue", amount: metrics.recoveredRevenue, fill: "#16a34a" },
      { name: "Lost Revenue", amount: metrics.lostRevenue, fill: brandColor },
    ],
    [metrics.recoveredRevenue, metrics.lostRevenue, brandColor]
  );

  const cards = [
    { label: "Total Incomplete Orders", value: metrics.total.toLocaleString(), icon: ShoppingCart, color: "text-foreground" },
    { label: "Recovered Orders", value: metrics.recoveredCount.toLocaleString(), icon: CheckCircle2, color: "text-emerald-600" },
    { label: "Pending Recovery", value: metrics.pendingCount.toLocaleString(), icon: Clock, color: "text-primary" },
    { label: "Recovery Rate", value: `${metrics.recoveryRate}%`, icon: TrendingUp, color: "text-primary" },
    { label: "Lost Revenue", value: `৳${metrics.lostRevenue.toLocaleString()}`, icon: AlertTriangle, color: "text-destructive" },
    { label: "Recovered Revenue", value: `৳${metrics.recoveredRevenue.toLocaleString()}`, icon: Wallet, color: "text-emerald-600" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-foreground">Recovery Analytics</h1>
          <p className="text-sm text-muted-foreground">Dynamic breakdown of incomplete orders, recovery performance, and revenue impact.</p>
        </div>

        <div className="inline-flex items-center rounded-xl border border-border bg-card p-1 gap-1">
          {([
            { key: "7d", label: "7 Days" },
            { key: "30d", label: "30 Days" },
            { key: "all", label: "All Time" },
          ] as const).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setRange(opt.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                range === opt.key
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6 Dynamic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 tabular-nums">
        {cards.map((c) => (
          <Card key={c.label} className="p-5 border-border flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
              <p className={`text-2xl font-bold ${c.color}`}>{loading ? "—" : c.value}</p>
            </div>
            <span className="h-10 w-10 rounded-xl bg-secondary text-primary border border-primary/15 flex items-center justify-center shrink-0">
              <c.icon className="h-5 w-5" />
            </span>
          </Card>
        ))}
      </div>

      {/* 3 Interactive Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Trend Over Time */}
        <Card className="p-6 border-border lg:col-span-2">
          <div className="mb-4">
            <h2 className="font-semibold text-base text-foreground">Incomplete Order Trend</h2>
            <p className="text-xs text-muted-foreground">Daily comparison of recovered versus pending incomplete orders.</p>
          </div>
          {dailyTrend.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-muted-foreground border border-dashed border-border rounded-xl">
              No incomplete checkout data recorded for this timeframe.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrend} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="recGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16a34a" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#16a34a" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="pendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={brandColor} stopOpacity={0.35} />
                      <stop offset="95%" stopColor={brandColor} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Area type="monotone" dataKey="recovered" name="Recovered" stroke="#16a34a" strokeWidth={2.5} fill="url(#recGrad)" />
                  <Area type="monotone" dataKey="pending" name="Pending Recovery" stroke={brandColor} strokeWidth={2.5} fill="url(#pendGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Chart 2: Order Status Breakdown */}
        <Card className="p-6 border-border">
          <div className="mb-4">
            <h2 className="font-semibold text-base text-foreground">Recovery Status Breakdown</h2>
            <p className="text-xs text-muted-foreground">Share of recovered orders compared to open pending drafts.</p>
          </div>
          {metrics.total === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-muted-foreground border border-dashed border-border rounded-xl">
              No status breakdown available yet.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusData}
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={90}
                    paddingAngle={4}
                    dataKey="value"
                    nameKey="name"
                  >
                    {statusData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: any) => [`${val} order(s)`, "Count"]} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Chart 3: Revenue Comparison */}
        <Card className="p-6 border-border">
          <div className="mb-4">
            <h2 className="font-semibold text-base text-foreground">Revenue Impact</h2>
            <p className="text-xs text-muted-foreground">Recovered revenue versus potential revenue awaiting follow-up.</p>
          </div>
          {metrics.total === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-muted-foreground border border-dashed border-border rounded-xl">
              No revenue data available yet.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenueData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `৳${Number(v).toLocaleString()}`} />
                  <Tooltip formatter={(val: any) => [`৳${Number(val).toLocaleString()}`, "Amount"]} />
                  <Bar dataKey="amount" radius={[8, 8, 0, 0]} maxBarSize={76}>
                    {revenueData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export default AdminRecoveryAnalytics;
