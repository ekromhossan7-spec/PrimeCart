import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import BrandMark from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

const ForgotPassword = () => {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    api<{ emailConfigured?: boolean }>("/api/auth/setup-status")
      .then((res) => setEmailConfigured(typeof res.emailConfigured === "boolean" ? res.emailConfigured : true))
      .catch(() => setEmailConfigured(true));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setError("Please enter a valid email address.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api<{ ok: boolean; message: string }>("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: trimmed }),
      });
      setSuccessMessage(
        res.message ||
          "If an account exists for that email address, we've sent a password reset link. It expires in 30 minutes."
      );
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send password reset link. Please try again.");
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
            <h1 className="font-display font-bold text-xl text-foreground pt-1">Forgot Password</h1>
            <p className="text-sm text-muted-foreground">
              {submitted
                ? "Check your inbox for the reset link."
                : "Enter your registered email address and we'll send you a secure link to reset your password."}
            </p>
          </div>

          {submitted ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900 px-4 py-4 flex items-start gap-3 text-sm text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-1">
                  <p className="font-semibold">Reset link requested</p>
                  <p className="text-xs leading-relaxed opacity-90">{successMessage}</p>
                </div>
              </div>

              <div className="text-xs text-muted-foreground flex items-start gap-2 rounded-lg bg-muted/50 px-3.5 py-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
                <span>
                  Don&rsquo;t see the email? Check your spam or junk folder. For your security, the link works once and
                  expires after 30 minutes.
                </span>
              </div>

              <Button asChild className="w-full">
                <Link to="/login">Return to Sign In</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {emailConfigured === false && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                  Password reset email service is not configured yet. Please contact the store administrator.
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="forgot-email">Registered Email Address</Label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="forgot-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="pl-9"
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Sending Reset Link..." : "Send Reset Link"}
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

export default ForgotPassword;
