import { useEffect, useState } from "react";
import { Mail, MessageSquare, ShieldCheck, KeyRound, AlertCircle, CheckCircle2, Send } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { toast } from "sonner";

type EmailProvider = "none" | "resend" | "webhook";
type SmsProvider = "none" | "twilio" | "gateway";

interface OtpSettingsResponse {
  ttl_seconds: number;
  resend_cooldown_seconds: number;
  max_attempts: number;
  max_resends: number;
  email_provider: EmailProvider;
  email_from: string;
  email_webhook_url: string;
  has_resend_api_key: boolean;
  resend_api_key_masked: string;
  has_email_webhook_key: boolean;
  email_webhook_key_masked: string;
  sms_provider: SmsProvider;
  twilio_account_sid: string;
  twilio_from_number: string;
  has_twilio_auth_token: boolean;
  twilio_auth_token_masked: string;
  sms_api_url: string;
  sms_sender_id: string;
  has_sms_api_key: boolean;
  sms_api_key_masked: string;
  encryption_configured: boolean;
  delivery_status: { email: boolean; phone: boolean };
  source: { email: "admin" | "env" | "none"; phone: "admin" | "env" | "none" };
}

const AdminOtpSettings = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<OtpSettingsResponse | null>(null);

  const [ttlMinutes, setTtlMinutes] = useState("5");
  const [resendCooldown, setResendCooldown] = useState("60");
  const [maxAttempts, setMaxAttempts] = useState("5");
  const [maxResends, setMaxResends] = useState("5");

  const [emailProvider, setEmailProvider] = useState<EmailProvider>("none");
  const [emailFrom, setEmailFrom] = useState("");
  const [emailWebhookUrl, setEmailWebhookUrl] = useState("");
  const [resendApiKey, setResendApiKey] = useState("");
  const [emailWebhookKey, setEmailWebhookKey] = useState("");
  const [clearResendKey, setClearResendKey] = useState(false);
  const [clearEmailWebhookKey, setClearEmailWebhookKey] = useState(false);

  const [smsProvider, setSmsProvider] = useState<SmsProvider>("none");
  const [twilioSid, setTwilioSid] = useState("");
  const [twilioFrom, setTwilioFrom] = useState("");
  const [twilioToken, setTwilioToken] = useState("");
  const [clearTwilioToken, setClearTwilioToken] = useState(false);
  const [smsApiUrl, setSmsApiUrl] = useState("");
  const [smsSenderId, setSmsSenderId] = useState("");
  const [smsApiKey, setSmsApiKey] = useState("");
  const [clearSmsKey, setClearSmsKey] = useState(false);

  const [testEmail, setTestEmail] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testingChannel, setTestingChannel] = useState<"email" | "phone" | null>(null);

  const hydrate = (res: OtpSettingsResponse) => {
    setData(res);
    setTtlMinutes(String(Math.max(1, Math.round(res.ttl_seconds / 60))));
    setResendCooldown(String(res.resend_cooldown_seconds));
    setMaxAttempts(String(res.max_attempts));
    setMaxResends(String(res.max_resends));

    setEmailProvider(res.email_provider);
    setEmailFrom(res.email_from || "");
    setEmailWebhookUrl(res.email_webhook_url || "");
    setResendApiKey("");
    setEmailWebhookKey("");
    setClearResendKey(false);
    setClearEmailWebhookKey(false);

    setSmsProvider(res.sms_provider);
    setTwilioSid(res.twilio_account_sid || "");
    setTwilioFrom(res.twilio_from_number || "");
    setTwilioToken("");
    setClearTwilioToken(false);
    setSmsApiUrl(res.sms_api_url || "");
    setSmsSenderId(res.sms_sender_id || "");
    setSmsApiKey("");
    setClearSmsKey(false);
  };

  useEffect(() => {
    api<OtpSettingsResponse>("/api/admin/otp-settings")
      .then(hydrate)
      .catch((err) => toast.error(err instanceof Error ? err.message : "Failed to load OTP settings"))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    const ttlSeconds = Math.round(Number(ttlMinutes) * 60);
    const cooldown = Math.round(Number(resendCooldown));
    const attempts = Math.round(Number(maxAttempts));
    const resends = Math.round(Number(maxResends));

    if (!Number.isFinite(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 1800) {
      toast.error("OTP expiration must be between 1 and 30 minutes.");
      return;
    }
    if (!Number.isFinite(cooldown) || cooldown < 15 || cooldown > 300) {
      toast.error("Resend cooldown must be between 15 and 300 seconds.");
      return;
    }
    if (!Number.isFinite(attempts) || attempts < 3 || attempts > 10) {
      toast.error("Max verification attempts must be between 3 and 10.");
      return;
    }
    if (!Number.isFinite(resends) || resends < 1 || resends > 10) {
      toast.error("Max resends per session must be between 1 and 10.");
      return;
    }

    setSaving(true);
    try {
      const updated = await api<OtpSettingsResponse>("/api/admin/otp-settings", {
        method: "PUT",
        body: JSON.stringify({
          ttl_seconds: ttlSeconds,
          resend_cooldown_seconds: cooldown,
          max_attempts: attempts,
          max_resends: resends,
          email_provider: emailProvider,
          email_from: emailFrom.trim(),
          email_webhook_url: emailWebhookUrl.trim(),
          resend_api_key: resendApiKey.trim() || undefined,
          clear_resend_api_key: clearResendKey,
          email_webhook_key: emailWebhookKey.trim() || undefined,
          clear_email_webhook_key: clearEmailWebhookKey,
          sms_provider: smsProvider,
          twilio_account_sid: twilioSid.trim(),
          twilio_from_number: twilioFrom.trim(),
          twilio_auth_token: twilioToken.trim() || undefined,
          clear_twilio_auth_token: clearTwilioToken,
          sms_api_url: smsApiUrl.trim(),
          sms_sender_id: smsSenderId.trim(),
          sms_api_key: smsApiKey.trim() || undefined,
          clear_sms_api_key: clearSmsKey,
        }),
      });
      hydrate(updated);
      toast.success("OTP & recovery settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save OTP settings");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (channel: "email" | "phone") => {
    const target = (channel === "email" ? testEmail : testPhone).trim();
    if (!target) {
      toast.error(channel === "email" ? "Enter a recipient email address" : "Enter a recipient mobile number");
      return;
    }
    setTestingChannel(channel);
    try {
      const res = await api<{ ok: boolean; message: string }>("/api/admin/otp-settings/test", {
        method: "POST",
        body: JSON.stringify({ channel, target }),
      });
      toast.success(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test delivery failed");
    } finally {
      setTestingChannel(null);
    }
  };

  const statusLabel = (ok: boolean, src: "admin" | "env" | "none") => {
    if (!ok) return "Not Configured";
    return src === "admin" ? "Active (Admin Settings)" : "Active (Server Env)";
  };

  if (loading) {
    return <div className="p-8 text-sm text-muted-foreground">Loading OTP &amp; recovery settings...</div>;
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl text-foreground">OTP &amp; Account Recovery</h1>
          <p className="text-sm text-muted-foreground">
            Configure email and SMS verification gateways, OTP expiry, resend intervals, and attempt limits. All API keys are encrypted on the server.
          </p>
        </div>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Saving..." : "Save OTP Settings"}
        </Button>
      </div>

      {data && !data.encryption_configured && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <p>
            <strong>CREDENTIAL_ENCRYPTION_KEY</strong> is not configured in server Secrets. Add a 32+ character key before saving gateway API secrets from the dashboard.
          </p>
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Card className="p-4 border-border flex items-center gap-3">
            {data.delivery_status.email ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold">Email OTP Delivery</p>
              <p className="text-xs text-muted-foreground truncate">
                {statusLabel(data.delivery_status.email, data.source.email)}
              </p>
            </div>
          </Card>
          <Card className="p-4 border-border flex items-center gap-3">
            {data.delivery_status.phone ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold">SMS OTP Delivery</p>
              <p className="text-xs text-muted-foreground truncate">
                {statusLabel(data.delivery_status.phone, data.source.phone)}
              </p>
            </div>
          </Card>
        </div>
      )}

      <Card className="p-6 border-border space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="h-9 w-9 rounded-xl bg-secondary text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="font-semibold text-base">OTP Security Policy</h2>
            <p className="text-xs text-muted-foreground">
              Applies to both Forgot Password account recovery and new user OTP registration.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="otp-ttl">OTP Expiration (minutes)</Label>
            <Input
              id="otp-ttl"
              type="number"
              min={1}
              max={30}
              value={ttlMinutes}
              onChange={(e) => setTtlMinutes(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Range: 1–30 minutes (default 5).</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="otp-cooldown">Resend Cooldown (seconds)</Label>
            <Input
              id="otp-cooldown"
              type="number"
              min={15}
              max={300}
              value={resendCooldown}
              onChange={(e) => setResendCooldown(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Range: 15–300 seconds (default 60).</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="otp-attempts">Max Verification Attempts</Label>
            <Input
              id="otp-attempts"
              type="number"
              min={3}
              max={10}
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Locks the code after too many wrong tries (3–10).</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="otp-resends">Max Resends per Session</Label>
            <Input
              id="otp-resends"
              type="number"
              min={1}
              max={10}
              value={maxResends}
              onChange={(e) => setMaxResends(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Limits resend abuse per recovery request (1–10).</p>
          </div>
        </div>
      </Card>

      <Card className="p-6 border-border space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="h-9 w-9 rounded-xl bg-secondary text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Mail className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="font-semibold text-base">Email OTP Delivery</h2>
            <p className="text-xs text-muted-foreground">
              Send password reset &amp; verification emails using Resend or a custom HTTPS email relay webhook.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email-provider">Email Provider</Label>
          <select
            id="email-provider"
            value={emailProvider}
            onChange={(e) => setEmailProvider(e.target.value as EmailProvider)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="none">None (use server environment variables if set)</option>
            <option value="resend">Resend API</option>
            <option value="webhook">Custom HTTPS Email / SMTP Relay Webhook</option>
          </select>
        </div>

        {emailProvider === "resend" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="email-from">Sender (From) Email</Label>
              <Input
                id="email-from"
                value={emailFrom}
                onChange={(e) => setEmailFrom(e.target.value)}
                placeholder="Prime Cart <no-reply@yourdomain.com>"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="resend-key">Resend API Key</Label>
                {data?.has_resend_api_key && !clearResendKey && (
                  <button
                    type="button"
                    onClick={() => setClearResendKey(true)}
                    className="text-xs text-destructive hover:underline"
                  >
                    Remove saved key ({data.resend_api_key_masked})
                  </button>
                )}
              </div>
              <Input
                id="resend-key"
                type="password"
                value={resendApiKey}
                onChange={(e) => {
                  setResendApiKey(e.target.value);
                  if (clearResendKey) setClearResendKey(false);
                }}
                placeholder={data?.has_resend_api_key && !clearResendKey ? "Leave blank to keep saved key" : "re_..."}
                autoComplete="off"
              />
            </div>
          </div>
        )}

        {emailProvider === "webhook" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email-webhook-url">Email Relay HTTPS URL</Label>
              <Input
                id="email-webhook-url"
                value={emailWebhookUrl}
                onChange={(e) => setEmailWebhookUrl(e.target.value)}
                placeholder="https://mailer.yourdomain.com/send-otp"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="email-webhook-key">Bearer Secret / API Key (optional)</Label>
                {data?.has_email_webhook_key && !clearEmailWebhookKey && (
                  <button
                    type="button"
                    onClick={() => setClearEmailWebhookKey(true)}
                    className="text-xs text-destructive hover:underline"
                  >
                    Remove saved key ({data.email_webhook_key_masked})
                  </button>
                )}
              </div>
              <Input
                id="email-webhook-key"
                type="password"
                value={emailWebhookKey}
                onChange={(e) => {
                  setEmailWebhookKey(e.target.value);
                  if (clearEmailWebhookKey) setClearEmailWebhookKey(false);
                }}
                placeholder={data?.has_email_webhook_key && !clearEmailWebhookKey ? "Leave blank to keep saved key" : "Enter bearer token"}
                autoComplete="off"
              />
            </div>
          </div>
        )}

        <div className="border-t border-border pt-4 flex flex-wrap gap-2 items-center">
          <Input
            type="email"
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="Test email recipient (save settings first)"
            className="flex-1 min-w-[220px]"
          />
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            disabled={testingChannel === "email" || !data?.delivery_status.email}
            onClick={() => handleTest("email")}
          >
            <Send className="h-3.5 w-3.5" />
            {testingChannel === "email" ? "Sending..." : "Send Test Email"}
          </Button>
        </div>
      </Card>

      <Card className="p-6 border-border space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="h-9 w-9 rounded-xl bg-secondary text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <MessageSquare className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="font-semibold text-base">SMS OTP Gateway</h2>
            <p className="text-xs text-muted-foreground">
              Deliver mobile OTP codes via Twilio or any custom HTTPS SMS gateway API.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="sms-provider">SMS Provider</Label>
          <select
            id="sms-provider"
            value={smsProvider}
            onChange={(e) => setSmsProvider(e.target.value as SmsProvider)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="none">None (use server environment variables if set)</option>
            <option value="twilio">Twilio SMS</option>
            <option value="gateway">Custom HTTPS SMS Gateway</option>
          </select>
        </div>

        {smsProvider === "twilio" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="twilio-sid">Account SID</Label>
              <Input
                id="twilio-sid"
                value={twilioSid}
                onChange={(e) => setTwilioSid(e.target.value)}
                placeholder="AC..."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="twilio-from">From Number</Label>
              <Input
                id="twilio-from"
                value={twilioFrom}
                onChange={(e) => setTwilioFrom(e.target.value)}
                placeholder="+15005550006"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="twilio-token">Auth Token</Label>
                {data?.has_twilio_auth_token && !clearTwilioToken && (
                  <button
                    type="button"
                    onClick={() => setClearTwilioToken(true)}
                    className="text-xs text-destructive hover:underline"
                  >
                    Remove saved token ({data.twilio_auth_token_masked})
                  </button>
                )}
              </div>
              <Input
                id="twilio-token"
                type="password"
                value={twilioToken}
                onChange={(e) => {
                  setTwilioToken(e.target.value);
                  if (clearTwilioToken) setClearTwilioToken(false);
                }}
                placeholder={data?.has_twilio_auth_token && !clearTwilioToken ? "Leave blank to keep saved token" : "Enter Twilio Auth Token"}
                autoComplete="off"
              />
            </div>
          </div>
        )}

        {smsProvider === "gateway" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sms-api-url">SMS Gateway HTTPS Endpoint URL</Label>
              <Input
                id="sms-api-url"
                value={smsApiUrl}
                onChange={(e) => setSmsApiUrl(e.target.value)}
                placeholder="https://sms-gateway.example.com/api/send"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sms-sender-id">Sender ID</Label>
              <Input
                id="sms-sender-id"
                value={smsSenderId}
                onChange={(e) => setSmsSenderId(e.target.value)}
                placeholder="PrimeCart"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="sms-api-key">API Key</Label>
                {data?.has_sms_api_key && !clearSmsKey && (
                  <button
                    type="button"
                    onClick={() => setClearSmsKey(true)}
                    className="text-xs text-destructive hover:underline"
                  >
                    Remove ({data.sms_api_key_masked})
                  </button>
                )}
              </div>
              <Input
                id="sms-api-key"
                type="password"
                value={smsApiKey}
                onChange={(e) => {
                  setSmsApiKey(e.target.value);
                  if (clearSmsKey) setClearSmsKey(false);
                }}
                placeholder={data?.has_sms_api_key && !clearSmsKey ? "Leave blank to keep saved key" : "Enter gateway API key"}
                autoComplete="off"
              />
            </div>
          </div>
        )}

        <div className="border-t border-border pt-4 flex flex-wrap gap-2 items-center">
          <Input
            type="tel"
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="Test mobile number (e.g. 017XXXXXXXX)"
            className="flex-1 min-w-[220px]"
          />
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            disabled={testingChannel === "phone" || !data?.delivery_status.phone}
            onClick={() => handleTest("phone")}
          >
            <Send className="h-3.5 w-3.5" />
            {testingChannel === "phone" ? "Sending..." : "Send Test SMS"}
          </Button>
        </div>
      </Card>

      <div className="flex items-center justify-between gap-3 pt-1">
        <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <KeyRound className="h-3.5 w-3.5 text-primary" />
          Credentials are encrypted with AES-256-GCM and never returned in full to the browser.
        </p>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Saving..." : "Save OTP Settings"}
        </Button>
      </div>
    </div>
  );
};

export default AdminOtpSettings;
