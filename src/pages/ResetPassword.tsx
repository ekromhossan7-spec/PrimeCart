import { useState } from "react";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import BrandMark from "@/components/BrandMark";
import { api } from "@/lib/api";
import { toast } from "sonner";

const ResetPassword = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(params.get("token") || "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      await api("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
      toast.success("Password updated. Please sign in.");
      navigate("/login");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-12 sm:py-16 flex items-center justify-center">
        <form onSubmit={handleSubmit} className="w-full max-w-md border border-border rounded-2xl p-6 sm:p-8 bg-card shadow-sm space-y-4">
          <div className="space-y-2 text-center">
            <BrandMark size="lg" layout="stacked" showTagline className="mx-auto" />
            <h1 className="font-display font-bold text-xl text-foreground pt-1">Set New Password</h1>
            <p className="text-sm text-muted-foreground">Enter your reset token and choose a new password.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rp-token">Reset Token</Label>
            <Input id="rp-token" value={token} onChange={(e) => setToken(e.target.value)} required placeholder="Paste reset token" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rp-password">New Password</Label>
            <div className="relative">
              <Input
                id="rp-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
                placeholder="At least 6 characters"
                autoComplete="new-password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rp-confirm">Confirm New Password</Label>
            <Input
              id="rp-confirm"
              type={showPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              minLength={6}
              required
              placeholder="Re-enter your new password"
              autoComplete="new-password"
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Updating..." : "Update Password"}
          </Button>
          <p className="text-xs text-center text-muted-foreground">
            Need a verification code instead?{" "}
            <Link to="/forgot-password" className="text-primary font-medium hover:underline">
              Recover with OTP
            </Link>
          </p>
        </form>
      </main>
      <Footer />
    </div>
  );
};

export default ResetPassword;
