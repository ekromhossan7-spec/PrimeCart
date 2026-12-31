import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, Mail, Phone, ShieldCheck, AlertCircle, RotateCw } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import OtpCodeInput from "@/components/auth/OtpCodeInput";
import { useAuth, type AuthUser } from "@/contexts/AuthContext";
import BrandMark from "@/components/BrandMark";
import { api } from "@/lib/api";
import { toast } from "sonner";

type RegisterChannel = "email" | "phone";

interface OtpChallengeResponse {
  challengeId: string;
  channel: RegisterChannel;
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

const Register = () => {
  const { completeAuth } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<"details" | "verify">("details");
  const [channel, setChannel] = useState<RegisterChannel>("email");
  const [fullName, setFullName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [challengeId, setChallengeId] = useState("");
  const [maskedIdentifier, setMaskedIdentifier] = useState("");
  const [otp, setOtp] = useState("");
  const [expiresIn, setExpiresIn] = useState(0);
  const [resendIn, setResendIn] = useState(0);

  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [isFirstRun, setIsFirstRun] = useState(false);
  const [deliveryStatus, setDeliveryStatus] = useState<{ email: boolean; phone: boolean } | null>(null);

  useEffect(() => {
    api<{ hasAdmin: boolean; delivery?: { email: boolean; phone: boolean } }>("/api/auth/setup-status")
      .then((res) => {
        setIsFirstRun(!res.hasAdmin);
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

  const switchChannel = (next: RegisterChannel) => {
    if (next === channel) return;
    setChannel(next);
    setIdentifier("");
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      toast.error("Please enter your full name");
      return;
    }
    if (!identifier.trim()) {
      toast.error(channel === "email" ? "Please enter your email address" : "Please enter your mobile number");
      return;
    }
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
      const res = await api<OtpChallengeResponse>("/api/auth/register/request-otp", {
        method: "POST",
        body: JSON.stringify({
          full_name: fullName.trim(),
          identifier: identifier.trim(),
          channel,
          password,
        }),
      });
      setChallengeId(res.challengeId);
      setMaskedIdentifier(res.maskedIdentifier);
      setExpiresIn(res.expiresInSeconds);
      setResendIn(res.resendCooldownSeconds);
      setOtp("");
      setStep("verify");
      toast.success(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send verification code");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp)) {
      toast.error("Please enter the 6-digit verification code");
      return;
    }
    setLoading(true);
    try {
      const res = await api<{ token: string; user: AuthUser }>("/api/auth/register/verify-otp", {
        method: "POST",
        body: JSON.stringify({ challenge_id: challengeId, otp }),
      });
      completeAuth(res.token, res.user);
      toast.success(res.user.isAdmin ? "Admin account created!" : "Account verified & created!");
      navigate(res.user.isAdmin ? "/admin" : "/account");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid verification code");
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendIn > 0 || resending) return;
    setResending(true);
    try {
      const res = await api<OtpChallengeResponse>("/api/auth/register/resend-otp", {
        method: "POST",
        body: JSON.stringify({ challenge_id: challengeId }),
      });
      setExpiresIn(res.expiresInSeconds);
      setResendIn(res.resendCooldownSeconds);
      setOtp("");
      toast.success(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not resend verification code");
    } finally {
      setResending(false);
    }
  };

  const channelUnavailable = deliveryStatus !== null && !deliveryStatus[channel];

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-12 sm:py-16 flex items-center justify-center">
        <div className="w-full max-w-md border border-border rounded-2xl p-6 sm:p-8 bg-card shadow-sm">
          {step === "details" ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div className="space-y-2 text-center">
                <BrandMark size="lg" layout="stacked" showTagline className="mx-auto" />
                <h1 className="font-display font-bold text-xl text-foreground pt-1">
                  {isFirstRun ? "Create Admin Account" : "Create Account"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {isFirstRun
                    ? "Set up the first administrator account for Prime Cart."
                    : "Register using either your email address or mobile number."}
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
                      ? "Email OTP delivery is not configured yet. Ask the store administrator to add email delivery credentials in server Secrets."
                      : "SMS OTP delivery is not configured yet. Ask the store administrator to add SMS delivery credentials in server Secrets."}
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="reg-name">Full Name</Label>
                <Input
                  id="reg-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  placeholder="Your full name"
                  autoComplete="name"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-identifier">
                  {channel === "email" ? "Email Address" : "Mobile Number"}
                </Label>
                <Input
                  id="reg-identifier"
                  type={channel === "email" ? "email" : "tel"}
                  inputMode={channel === "email" ? "email" : "tel"}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  placeholder={channel === "email" ? "you@example.com" : "017XXXXXXXX or +88017XXXXXXXX"}
                  autoComplete={channel === "email" ? "email" : "tel"}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-password">Password</Label>
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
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
                <Label htmlFor="reg-confirm-password">Confirm Password</Label>
                <Input
                  id="reg-confirm-password"
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading || channelUnavailable}>
                {loading ? "Sending code..." : "Send Verification Code"}
              </Button>

              <p className="text-sm text-center text-muted-foreground pt-1">
                Already have an account?{" "}
                <Link to="/login" className="text-primary font-medium hover:underline">
                  Sign in
                </Link>
              </p>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div className="space-y-2 text-center">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary mx-auto">
                  <ShieldCheck className="h-6 w-6" />
                </span>
                <h1 className="font-display font-bold text-xl text-foreground">Verify Your {channel === "email" ? "Email" : "Mobile Number"}</h1>
                <p className="text-sm text-muted-foreground">
                  Enter the 6-digit code sent to{" "}
                  <span className="font-medium text-foreground">{maskedIdentifier}</span>
                </p>
              </div>

              <OtpCodeInput value={otp} onChange={setOtp} disabled={loading} />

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
                {loading ? "Verifying..." : "Verify & Create Account"}
              </Button>

              <button
                type="button"
                onClick={() => {
                  setStep("details");
                  setOtp("");
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Change {channel === "email" ? "email address" : "mobile number"}
              </button>
            </form>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Register;
