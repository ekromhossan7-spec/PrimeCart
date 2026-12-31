import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { useTheme } from "@/contexts/ThemeContext";
import { api } from "@/lib/api";

const AdminVisitorAnalytics = () => {
  const { brandColor } = useTheme();
  const [views, setViews] = useState<any[]>([]);

  useEffect(() => {
    api<any[]>("/api/admin/analytics/visitors?days=30")
      .then((res) => setViews(Array.isArray(res) ? res : []))
      .catch(() => {});
  }, []);

  const uniqueVisitors = new Set(views.map((v) => v.visitor_id)).size;

  const pageCounts = new Map<string, number>();
  for (const v of views) {
    const p = String(v.path || "/");
    pageCounts.set(p, (pageCounts.get(p) || 0) + 1);
  }
  const topPages = Array.from(pageCounts.entries())
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-2xl">Visitor Analytics</h1>
        <p className="text-sm text-muted-foreground">Storefront page views over the last 30 days.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 tabular-nums">
        <Card className="p-5 border-border"><p className="text-xs text-muted-foreground">Total Page Views</p><p className="text-2xl font-bold mt-1">{views.length.toLocaleString()}</p></Card>
        <Card className="p-5 border-border"><p className="text-xs text-muted-foreground">Unique Visitors</p><p className="text-2xl font-bold mt-1 text-primary">{uniqueVisitors.toLocaleString()}</p></Card>
      </div>
      <Card className="p-6 border-border space-y-4">
        <h2 className="font-semibold text-base">Top Visited Pages</h2>
        {topPages.length === 0 ? (
          <p className="text-sm text-muted-foreground">No visitor data yet.</p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topPages}>
                <XAxis dataKey="path" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill={brandColor} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
    </div>
  );
};

export default AdminVisitorAnalytics;
