import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { User, Package, LogOut, ShieldCheck, KeyRound, Eye, EyeOff, AlertCircle } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { api, setAuthToken } from "@/lib/api";
import { toast } from "sonner";

const Account = () => {
  const { user, loading: authLoading, canAccessAdmin, signOut, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState({ full_name: "", email: "", phone: "", email_verified: false, phone_verified: false });
  const [orders, setOrders] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
  const [showPasswords, setShowPasswords] = useState({ current: false, next: false, confirm: false });
  const [passwordError, setPasswordError] = useState("");
  const [updatingPassword, setUpdatingPassword] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login");
      return;
    }
    if (!user) return;
    api<any>("/api/account/profile")
      .then((p) =>
        setProfile({
          full_name: p.full_name || "",
          email: p.email || "",
          phone: p.phone || "",
          email_verified: Boolean(p.email_verified),
          phone_verified: Boolean(p.phone_verified),
        })
      )
      .catch(() => {});
    api<any[]>("/api/account/orders")
      .then((o) => { if (Array.isArray(o)) setOrders(o); })
      .catch(() => {});
  }, [user, authLoading, navigate]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api("/api/account/profile", {
        method: "PUT",
        body: JSON.stringify({ full_name: profile.full_name, phone: profile.phone }),
      });
      await refreshUser();
      toast.success("Profile updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update profile");
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError("");

    if (!passwordForm.current) {
      setPasswordError("Please enter your current password.");
      return;
    }
    if (passwordForm.next.length < 6) {
      setPasswordError("New password must be at least 6 characters.");
      return;
    }
    if (passwordForm.next.length > 128) {
      setPasswordError("New password must be 128 characters or fewer.");
      return;
    }
    if (passwordForm.next === passwordForm.current) {
      setPasswordError("New password must be different from your current password.");
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }

    setUpdatingPassword(true);
    try {
      const res = await api<{ ok: boolean; token?: string; message?: string }>("/api/account/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: passwordForm.current,
          new_password: passwordForm.next,
          confirm_password: passwordForm.confirm,
        }),
      });
      if (res.token) {
        setAuthToken(res.token);
      }
      setPasswordForm({ current: "", next: "", confirm: "" });
      setShowPasswords({ current: false, next: false, confirm: false });
      toast.success(res.message || "Password updated successfully.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update password.";
      setPasswordError(msg);
      toast.error(msg);
    } finally {
      setUpdatingPassword(false);
    }
  };

  if (authLoading || !user) return null;

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar /><Header />
      <main className="flex-1 container mx-auto px-4 py-10 max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-3xl text-foreground">My Account</h1>
            <p className="text-sm text-muted-foreground">{user.email || user.phone || user.full_name}</p>
          </div>
          <div className="flex items-center gap-2">
            {canAccessAdmin && (
              <Button asChild variant="outline" className="gap-1.5">
                <Link to="/admin"><ShieldCheck className="h-4 w-4" /> Admin Panel</Link>
              </Button>
            )}
            <Button variant="ghost" className="gap-1.5" onClick={async () => { await signOut(); navigate("/"); }}>
              <LogOut className="h-4 w-4" /> Sign Out
            </Button>
          </div>
        </div>

        <Tabs defaultValue="profile" className="space-y-6">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="profile" className="gap-1.5"><User className="h-4 w-4" /> Profile</TabsTrigger>
            <TabsTrigger value="orders" className="gap-1.5"><Package className="h-4 w-4" /> Orders ({orders.length})</TabsTrigger>
            <TabsTrigger value="password" className="gap-1.5"><KeyRound className="h-4 w-4" /> Change Password</TabsTrigger>
          </TabsList>

          <TabsContent value="profile">
            <div className="border border-border rounded-xl p-6 bg-card space-y-4 max-w-lg">
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input value={profile.full_name} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Mobile Number</Label>
                  {profile.phone_verified && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" /> Verified
                    </span>
                  )}
                </div>
                <Input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} disabled={profile.phone_verified} placeholder="Add mobile number" />
              </div>
              {profile.email && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label>Email</Label>
                    {profile.email_verified && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <ShieldCheck className="h-3.5 w-3.5" /> Verified
                      </span>
                    )}
                  </div>
                  <Input value={profile.email} disabled />
                </div>
              )}
              <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save Profile"}</Button>
            </div>
          </TabsContent>

          <TabsContent value="orders" className="space-y-4">
            {orders.length === 0 ? (
              <div className="border border-border rounded-xl p-10 text-center text-muted-foreground bg-card">
                You have not placed any orders yet.
              </div>
            ) : (
              orders.map((o) => (
                <div key={o.id} className="border border-border rounded-xl p-5 bg-card flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-semibold text-foreground tabular-nums">{o.order_number}</p>
                    <p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleDateString()} · {o.items?.length || 0} item(s)</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-bold text-primary tabular-nums">৳{Number(o.total).toLocaleString()}</span>
                    <span className="text-xs font-semibold capitalize px-2.5 py-1 rounded-md bg-secondary text-primary">{o.order_status}</span>
                  </div>
                </div>
              ))
            )}
          </TabsContent>

          <TabsContent value="password">
            <form onSubmit={handleChangePassword} className="border border-border rounded-xl p-6 bg-card space-y-4 max-w-lg">
              <div>
                <h2 className="font-semibold text-base text-foreground">Change Password</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Update your password to keep your account secure. Other active sessions will be signed out after the change.
                </p>
              </div>

              {passwordError && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{passwordError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="current-password">Current Password</Label>
                <div className="relative">
                  <Input
                    id="current-password"
                    type={showPasswords.current ? "text" : "password"}
                    autoComplete="current-password"
                    value={passwordForm.current}
                    onChange={(e) => {
                      setPasswordForm({ ...passwordForm, current: e.target.value });
                      if (passwordError) setPasswordError("");
                    }}
                    placeholder="Enter current password"
                    className="pr-10"
                    disabled={updatingPassword}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPasswords.current ? "Hide current password" : "Show current password"}
                    onClick={() => setShowPasswords((p) => ({ ...p, current: !p.current }))}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPasswords.current ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-password">New Password</Label>
                <div className="relative">
                  <Input
                    id="new-password"
                    type={showPasswords.next ? "text" : "password"}
                    autoComplete="new-password"
                    value={passwordForm.next}
                    onChange={(e) => {
                      setPasswordForm({ ...passwordForm, next: e.target.value });
                      if (passwordError) setPasswordError("");
                    }}
                    placeholder="Enter new password"
                    className="pr-10"
                    minLength={6}
                    maxLength={128}
                    disabled={updatingPassword}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPasswords.next ? "Hide new password" : "Show new password"}
                    onClick={() => setShowPasswords((p) => ({ ...p, next: !p.next }))}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPasswords.next ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">Must be at least 6 characters and different from your current password.</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirm-new-password">Confirm New Password</Label>
                <div className="relative">
                  <Input
                    id="confirm-new-password"
                    type={showPasswords.confirm ? "text" : "password"}
                    autoComplete="new-password"
                    value={passwordForm.confirm}
                    onChange={(e) => {
                      setPasswordForm({ ...passwordForm, confirm: e.target.value });
                      if (passwordError) setPasswordError("");
                    }}
                    placeholder="Re-enter new password"
                    className="pr-10"
                    minLength={6}
                    maxLength={128}
                    disabled={updatingPassword}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPasswords.confirm ? "Hide confirm password" : "Show confirm password"}
                    onClick={() => setShowPasswords((p) => ({ ...p, confirm: !p.confirm }))}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPasswords.confirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button type="submit" disabled={updatingPassword}>
                {updatingPassword ? "Updating Password..." : "Update Password"}
              </Button>
            </form>
          </TabsContent>
        </Tabs>

        <div>
          <Link to="/my-reviews" className="text-sm font-medium text-primary hover:underline">View my submitted reviews →</Link>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Account;
