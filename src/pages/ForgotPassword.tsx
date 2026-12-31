import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, KeyRound, Mail, Phone, RotateCw, ShieldCheck, AlertCircle } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import OtpCodeInput from "@/components/auth/OtpCodeInput";
import BrandMark from "@/components/BrandMark";
import { api } from "@/lib/api";
import { toast } from "sonner";

type RecoveryChannel = "email" | "phone";
type RecoveryStep = "request" | "verify" | "reset";

interface OtpChallengeResponse {
  challengeId: string;
  channel: RecoveryChannel;
  maskedIdentifier: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  message: string;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, seconds);
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

const ForgotPassword = () => {
  const navigate = useNavigate();

  const [step, setStep] = useState<RecoveryStep>("request");
  const [channel, setChannel] = useState<RecoveryChannel>("email");
  const [identifier, setIdentifier] = useState("");

  const [challengeId, setChallengeId] = useState("");
  const [maskedIdentifier, setMaskedIdentifier] = useState("");
  const [otp, setOtp] = useState("");
  const [expiresIn, setExpiresIn] = useState(0);
  const [resendIn, setResendIn] = useState(0);

  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [formError, setFormError] = useState("");
  const [deliveryStatus, setDeliveryStatus] = useState<{ email: boolean; phone: boolean } | null>(null);

  useEffect(() => {
    api<{ hasAdmin: boolean; delivery?: { email: boolean; phone: boolean } }>("/api/auth/setup-status")
      .then((res) => {
        if (res.delivery) setDeliveryStatus(res.delivery);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (step !== "verify") return;
    if (expiresIn <= 0 && resendIn <= 0) return;
    const timer = window.setInterval(() => {
      setExpiresIn((prev) => (prev > 0 ? prev - 1 : 0));
      setResendIn((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, expiresIn, resendIn]);

  const switchChannel = (next: RecoveryChannel) => {
    if (next === channel) return;
    setChannel(next);
    setIdentifier("");
    setFormError("");
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (!identifier.trim()) {
      const msg = channel === "email" ? "Enter your registered email address" : "Enter your registered mobile number";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    setLoading(true);
    try {
      const res = await api<OtpChallengeResponse>("/api/auth/forgot-password/request-otp", {
        method: "POST",
        body: JSON.stringify({ identifier: identifier.trim(), channel }),
      });
      setChallengeId(res.challengeId);
      setMaskedIdentifier(res.maskedIdentifier);
      setExpiresIn(res.expiresInSeconds);
      setResendIn(res.resendCooldownSeconds);
      setOtp("");
      setFormError("");
      setStep("verify");
      toast.success(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not process request";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (!/^\d{6}$/.test(otp)) {
      const msg = "Enter the 6-digit verification code";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    setLoading(true);
    try {
      const res = await api<{ resetToken: string; message: string }>("/api/auth/forgot-password/verify-otp", {
        method: "POST",
        body: JSON.stringify({ challenge_id: challengeId, otp }),
      });
      setResetToken(res.resetToken);
      setFormError("");
      setStep("reset");
      toast.success(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid verification code";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendIn > 0 || resending) return;
    setFormError("");
    setResending(true);
    try {
      const res = await api<OtpChallengeResponse>("/api/auth/forgot-password/resend-otp", {
        method: "POST",
        body: JSON.stringify({ challenge_id: challengeId }),
      });
      setExpiresIn(res.expiresInSeconds);
      setResendIn(res.resendCooldownSeconds);
      setOtp("");
      setFormError("");
      toast.success(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not resend code";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (newPassword.length < 6) {
      const msg = "Password must be at least 6 characters";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    if (newPassword !== confirmPassword) {
      const msg = "Passwords do not match";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    setLoading(true);
    try {
      const res = await api<{ ok: boolean; message?: string }>("/api/auth/forgot-password/reset", {
        method: "POST",
        body: JSON.stringify({ reset_token: resetToken, password: newPassword }),
      });
      toast.success(res.message || "Password updated. Please sign in.");
      navigate("/login");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reset password";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const channelUnavailable = deliveryStatus !== null && !deliveryStatus[channel];

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-12 sm:py-16 flex items-center justify-center">
        <div className="w-full max-w-md border border-border rounded-2xl p-6 sm:p-8 bg-card shadow-sm">
          {step === "request" && (
            <form onSubmit={handleRequestOtp} className="space-y-5">
              <div className="space-y-2 text-center">
                <BrandMark size="lg" layout="stacked" showTagline className="mx-auto" />
                <h1 className="font-display font-bold text-xl text-foreground pt-1">Forgot Password</h1>
                <p className="text-sm text-muted-foreground">
                  Recover your account using your registered email address or mobile number.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
                <button
                  type="button"
                  onClick={() => switchChannel("email")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs sm:text-sm font-medium transition-all ${
                    channel === "email"
                      ? "bg-card text-primary shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  Email
                </button>
                <button
                  type="button"
                  onClick={() => switchChannel("phone")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs sm:text-sm font-medium transition-all ${
                    channel === "phone"
                      ? "bg-card text-primary shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Phone className="h-3.5 w-3.5" />
                  Mobile Number
                </button>
              </div>

              {channelUnavailable && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <p>
                    {channel === "email"
                      ? "Email OTP delivery is not configured yet. Ask the store administrator to configure it in Admin → OTP & Recovery Settings."
                      : "SMS OTP delivery is not configured yet. Ask the store administrator to configure it in Admin → OTP & Recovery Settings."}
                  </p>
                </div>
              )}

              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="fp-identifier">
                  {channel === "email" ? "Registered Email Address" : "Registered Mobile Number"}
                </Label>
                <Input
                  id="fp-identifier"
                  type={channel === "email" ? "email" : "tel"}
                  inputMode={channel === "email" ? "email" : "tel"}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  placeholder={channel === "email" ? "you@example.com" : "017XXXXXXXX or +88017XXXXXXXX"}
                  autoComplete={channel === "email" ? "email" : "tel"}
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading || channelUnavailable}>
                {loading ? "Sending code..." : "Send Reset Code"}
              </Button>

              <div className="text-center">
                <Link to="/login" className="text-xs font-medium text-primary hover:underline">
                  Back to Sign In
                </Link>
              </div>
            </form>
          )}

          {step === "verify" && (
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div className="space-y-2 text-center">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary mx-auto">
                  <ShieldCheck className="h-6 w-6" />
                </span>
                <h1 className="font-display font-bold text-xl text-foreground">Enter Reset Code</h1>
                <p className="text-sm text-muted-foreground">
                  If an account matches <span className="font-medium text-foreground">{maskedIdentifier}</span>, a 6-digit code was sent.
                </p>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <OtpCodeInput value={otp} onChange={(val) => { setOtp(val); if (formError) setFormError(""); }} disabled={loading} />

              <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                <span>
                  {expiresIn > 0 ? (
                    <>Code expires in <span className="font-semibold text-foreground tabular-nums">{formatCountdown(expiresIn)}</span></>
                  ) : (
                    <span className="font-medium text-destructive">Code expired</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendIn > 0 || resending}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed"
                >
                  <RotateCw className={`h-3 w-3 ${resending ? "animate-spin" : ""}`} />
                  {resendIn > 0 ? `Resend in ${resendIn}s` : resending ? "Sending..." : "Resend Code"}
                </button>
              </div>

              <Button type="submit" className="w-full" disabled={loading || otp.length !== 6 || expiresIn <= 0}>
                {loading ? "Verifying..." : "Verify Code"}
              </Button>

              <button
                type="button"
                onClick={() => {
                  setStep("request");
                  setOtp("");
                  setFormError("");
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Use a different {channel === "email" ? "email address" : "mobile number"}
              </button>
            </form>
          )}

          {step === "reset" && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="space-y-2 text-center">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary mx-auto">
                  <KeyRound className="h-6 w-6" />
                </span>
                <h1 className="font-display font-bold text-xl text-foreground">Set New Password</h1>
                <p className="text-sm text-muted-foreground">
                  Choose a strong new password for your Prime Cart account.
                </p>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="fp-new-password">New Password</Label>
                <div className="relative">
                  <Input
                    id="fp-new-password"
                    type={showPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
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
                <Label htmlFor="fp-confirm-password">Confirm New Password</Label>
                <Input
                  id="fp-confirm-password"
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
                {loading ? "Updating password..." : "Update Password"}
              </Button>
            </form>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default ForgotPassword;
