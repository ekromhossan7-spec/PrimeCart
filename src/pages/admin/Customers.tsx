import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

const AdminCustomers = () => {
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<any[]>("/api/admin/customers")
      .then((res) => setCustomers(Array.isArray(res) ? res : []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-2xl">Customers</h1>
        <p className="text-sm text-muted-foreground">Registered customer and administrator accounts.</p>
      </div>
      <Card className="border-border overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Loading...</div>
        ) : customers.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No accounts found.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="text-left py-3 px-4">Name</th>
                <th className="text-left py-3 px-4">Email</th>
                <th className="text-left py-3 px-4">Phone</th>
                <th className="text-left py-3 px-4">Role</th>
                <th className="text-right py-3 px-4">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 px-4 font-medium">{c.full_name || "—"}</td>
                  <td className="py-3 px-4 text-muted-foreground">{c.email || "—"}</td>
                  <td className="py-3 px-4 text-muted-foreground">{c.phone || "—"}</td>
                  <td className="py-3 px-4 capitalize text-xs font-medium text-primary">{(c.roles || []).join(", ") || "user"}</td>
                  <td className="py-3 px-4 text-right text-muted-foreground">{new Date(c.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
};

export default AdminCustomers;
