import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, Eye, EyeOff } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import BrandMark from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { toast } from "sonner";

const ResetPassword = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = (params.get("token") || "").trim();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasValidLength = password.length >= 6;
  const passwordsMatch = password.length > 0 && confirmPassword.length > 0 && password === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setError("This password reset link is missing or invalid. Please request a new reset email.");
      return;
    }
    if (password.length < 6) {
      setError("New password must be at least 6 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("New password and confirm password do not match.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api<{ ok: boolean; message: string }>("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          token,
          password,
          confirm_password: confirmPassword,
        }),
      });
      setCompleted(true);
      toast.success(res.message || "Password reset successfully.");
      setTimeout(() => navigate("/login"), 2000);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "This password reset link is invalid or has expired. Please request a new one."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-12 sm:py-16 flex items-center justify-center">
        <div className="w-full max-w-md border border-border rounded-2xl p-6 sm:p-8 bg-card shadow-sm space-y-5">
          <div className="space-y-2.5 text-center">
            <BrandMark size="lg" layout="stacked" showTagline className="mx-auto" />
            <h1 className="font-display font-bold text-xl text-foreground pt-1">Reset Password</h1>
            <p className="text-sm text-muted-foreground">
              {completed
                ? "Your password has been updated."
                : "Choose a strong new password for your account."}
            </p>
          </div>

          {!token ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-4 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div className="space-y-1">
                  <p className="font-semibold">Invalid or missing reset link</p>
                  <p className="text-xs leading-relaxed opacity-90">
                    Open the reset link directly from your email, or request a new password reset link below.
                  </p>
                </div>
              </div>
              <Button asChild className="w-full">
                <Link to="/forgot-password">Request New Reset Link</Link>
              </Button>
              <p className="text-center">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Return to Sign In
                </Link>
              </p>
            </div>
          ) : completed ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900 px-4 py-4 flex items-start gap-3 text-sm text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-1">
                  <p className="font-semibold">Password updated</p>
                  <p className="text-xs leading-relaxed opacity-90">
                    For your security, all previous active sessions have been signed out. Redirecting you to Sign In...
                  </p>
                </div>
              </div>
              <Button asChild className="w-full">
                <Link to="/login">Sign In Now</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive space-y-1">
                  <p>{error}</p>
                  {(error.toLowerCase().includes("expired") || error.toLowerCase().includes("used") || error.toLowerCase().includes("invalid")) && (
                    <Link to="/forgot-password" className="inline-block text-xs font-semibold underline">
                      Request a new reset link
                    </Link>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="reset-new-password">New Password</Label>
                <div className="relative">
                  <Input
                    id="reset-new-password"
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
                <Label htmlFor="reset-confirm-password">Confirm New Password</Label>
                <div className="relative">
                  <Input
                    id="reset-confirm-password"
                    type={showConfirm ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    minLength={6}
                    required
                    placeholder="Re-enter your new password"
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    aria-label={showConfirm ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {(password.length > 0 || confirmPassword.length > 0) && (
                <ul className="text-xs space-y-1 px-1">
                  <li className={hasValidLength ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}>
                    {hasValidLength ? "✓" : "•"} At least 6 characters
                  </li>
                  <li className={passwordsMatch ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}>
                    {passwordsMatch ? "✓" : "•"} Passwords match
                  </li>
                </ul>
              )}

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Updating Password..." : "Reset Password"}
              </Button>

              <p className="text-center pt-1">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Return to Sign In
                </Link>
              </p>
            </form>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default ResetPassword;
