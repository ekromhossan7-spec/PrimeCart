import { useEffect, useState } from "react";
import {
  Save,
  Send,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

interface TrackingSettingsResponse {
  enabled: boolean;
  pixel_id: string;
  ga_measurement_id: string;
  gtm_container_id: string;
  capi_enabled: boolean;
  has_capi_token: boolean;
  capi_token_masked: string;
  test_event_code: string;
  encryption_configured: boolean;
  updated_at: string | null;
}

const EVENT_DOCS = [
  { name: "PageView", trigger: "Every storefront & landing page load", dedup: "event_id" },
  { name: "ViewContent", trigger: "Product detail & landing page product view", dedup: "event_id" },
  { name: "AddToCart", trigger: "Customer adds an item to cart", dedup: "event_id" },
  { name: "InitiateCheckout", trigger: "Opens cart/checkout or jumps to landing order form", dedup: "event_id" },
  { name: "AddPaymentInfo", trigger: "Submits order form (mapped safely without card data)", dedup: "event_id" },
  { name: "Purchase", trigger: "Authoritative server order creation (POST /api/orders)", dedup: "order.meta_event_id" },
];

const TrackingSettings = () => {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission("tracking.edit");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [pixelId, setPixelId] = useState("");
  const [capiTokenInput, setCapiTokenInput] = useState("");
  const [testEventCode, setTestEventCode] = useState("");
  const [gaId, setGaId] = useState("");
  const [gtmId, setGtmId] = useState("");

  const [meta, setMeta] = useState<{
    hasToken: boolean;
    tokenMasked: string;
    capiEnabled: boolean;
    encryptionConfigured: boolean;
    updatedAt: string | null;
  }>({
    hasToken: false,
    tokenMasked: "",
    capiEnabled: false,
    encryptionConfigured: false,
    updatedAt: null,
  });

  const [testResult, setTestResult] = useState<{ sent: boolean; message: string } | null>(null);

  const applyServerState = (res: TrackingSettingsResponse) => {
    setEnabled(res.enabled);
    setPixelId(res.pixel_id || "");
    setTestEventCode(res.test_event_code || "");
    setGaId(res.ga_measurement_id || "");
    setGtmId(res.gtm_container_id || "");
    setMeta({
      hasToken: res.has_capi_token,
      tokenMasked: res.capi_token_masked,
      capiEnabled: res.capi_enabled,
      encryptionConfigured: res.encryption_configured,
      updatedAt: res.updated_at,
    });
  };

  useEffect(() => {
    setLoading(true);
    api<TrackingSettingsResponse>("/api/admin/tracking-settings")
      .then(applyServerState)
      .catch((err) => toast.error(err instanceof Error ? err.message : "Failed to load tracking settings"))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setTestResult(null);
    try {
      const res = await api<TrackingSettingsResponse>("/api/admin/tracking-settings", {
        method: "PUT",
        body: JSON.stringify({
          enabled,
          pixel_id: pixelId.trim(),
          capi_access_token: capiTokenInput.trim() || undefined,
          test_event_code: testEventCode.trim(),
          ga_measurement_id: gaId.trim(),
          gtm_container_id: gtmId.trim(),
        }),
      });
      applyServerState(res);
      setCapiTokenInput("");
      toast.success("Tracking settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save tracking settings");
    } finally {
      setSaving(false);
    }
  };

  const handleClearToken = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const res = await api<TrackingSettingsResponse>("/api/admin/tracking-settings", {
        method: "PUT",
        body: JSON.stringify({
          enabled,
          pixel_id: pixelId.trim(),
          clear_capi_token: true,
          test_event_code: testEventCode.trim(),
          ga_measurement_id: gaId.trim(),
          gtm_container_id: gtmId.trim(),
        }),
      });
      applyServerState(res);
      toast.success("CAPI access token removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear token");
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api<{ sent: boolean; skipped?: boolean; status?: number; error?: string }>(
        "/api/admin/tracking-settings/test",
        {
          method: "POST",
          body: JSON.stringify({
            test_event_code: testEventCode.trim(),
            url: window.location.origin,
          }),
        }
      );
      if (res.sent) {
        setTestResult({
          sent: true,
          message: `Test PageView delivered to Meta Conversion API (HTTP ${res.status || 200}). Check Events Manager → Test Events.`,
        });
      } else {
        setTestResult({
          sent: false,
          message: res.error || "Test event was skipped. Confirm tracking is enabled and credentials are saved.",
        });
      }
    } catch (err) {
      setTestResult({
        sent: false,
        message: err instanceof Error ? err.message : "Test event failed.",
      });
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-20 flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Tracking & Meta Pixel</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Configure Facebook (Meta) Pixel, encrypted server-side Conversion API (CAPI), GA4, and GTM with consent gating.
        </p>
      </div>

      {!meta.encryptionConfigured && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3 text-sm text-amber-800 dark:text-amber-200">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Encryption key not set for Conversion API</p>
            <p className="text-xs mt-0.5 opacity-90">
              Browser-side Meta Pixel, GA4, and GTM work normally, but saving a server-side CAPI access token requires{" "}
              <code className="font-mono font-semibold">CREDENTIAL_ENCRYPTION_KEY</code> in Settings → Secrets.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Global Toggle */}
        <div className="rounded-2xl border border-border bg-card p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-semibold text-base text-foreground">Enable Global Tracking</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Third-party scripts (Pixel, GA4, GTM) load only after visitors accept the privacy consent banner.
              </p>
            </div>
          </div>
          <Switch checked={enabled} onCheckedChange={setEnabled} disabled={!canEdit} />
        </div>

        {/* Meta Pixel & CAPI */}
        <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-base text-foreground">Meta (Facebook) Pixel & Conversion API</h2>
              <p className="text-xs text-muted-foreground">
                Events are deduplicated across browser and server using a shared <code className="font-mono">event_id</code>.
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                meta.capiEnabled ? "bg-emerald-500/15 text-emerald-700" : "bg-muted text-muted-foreground"
              }`}
            >
              {meta.capiEnabled ? "CAPI Active" : "CAPI Inactive"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="pixel-id">Meta Pixel ID</Label>
              <Input
                id="pixel-id"
                value={pixelId}
                onChange={(e) => setPixelId(e.target.value)}
                placeholder="e.g. 123456789012345"
                className="mt-1 font-mono"
                disabled={!canEdit}
              />
            </div>
            <div>
              <Label htmlFor="test-code">Test Event Code (optional)</Label>
              <Input
                id="test-code"
                value={testEventCode}
                onChange={(e) => setTestEventCode(e.target.value)}
                placeholder="e.g. TEST12345"
                className="mt-1 font-mono"
                disabled={!canEdit}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="capi-token">Conversion API Access Token (encrypted on server)</Label>
            {meta.hasToken && (
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                <span className="font-mono text-muted-foreground">Saved token: {meta.tokenMasked}</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleClearToken}
                    className="inline-flex items-center gap-1 text-destructive hover:underline font-medium"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </button>
                )}
              </div>
            )}
            <Input
              id="capi-token"
              type="password"
              autoComplete="new-password"
              value={capiTokenInput}
              onChange={(e) => setCapiTokenInput(e.target.value)}
              placeholder={meta.hasToken ? "Paste a new token to replace existing..." : "EAA..."}
              className="mt-1 font-mono text-xs"
              disabled={!canEdit}
            />
            <p className="text-[11px] text-muted-foreground">
              Tokens are encrypted with AES-256-GCM on the server and are never returned to browsers or storefront pages.
            </p>
          </div>
        </div>

        {/* Google Analytics & GTM */}
        <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <h2 className="font-semibold text-base text-foreground">Google Analytics 4 & Tag Manager</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="ga-id">GA4 Measurement ID</Label>
              <Input
                id="ga-id"
                value={gaId}
                onChange={(e) => setGaId(e.target.value)}
                placeholder="G-XXXXXXXXXX"
                className="mt-1 font-mono"
                disabled={!canEdit}
              />
            </div>
            <div>
              <Label htmlFor="gtm-id">GTM Container ID</Label>
              <Input
                id="gtm-id"
                value={gtmId}
                onChange={(e) => setGtmId(e.target.value)}
                placeholder="GTM-XXXXXXX"
                className="mt-1 font-mono"
                disabled={!canEdit}
              />
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-3">
          {canEdit && (
            <Button type="submit" disabled={saving} className="gap-1.5">
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Tracking Settings"}
            </Button>
          )}
          {canEdit && (
            <Button
              type="button"
              variant="outline"
              onClick={handleSendTest}
              disabled={testing || !pixelId || !meta.hasToken}
              className="gap-1.5"
            >
              <Send className="h-4 w-4" />
              {testing ? "Sending Test..." : "Send Test Event"}
            </Button>
          )}
          {meta.updatedAt && (
            <span className="text-xs text-muted-foreground ml-auto">
              Last updated: {new Date(meta.updatedAt).toLocaleString()}
            </span>
          )}
        </div>

        {testResult && (
          <div
            className={`rounded-xl border p-4 flex items-start gap-2.5 text-sm ${
              testResult.sent
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                : "border-destructive/30 bg-destructive/10 text-destructive"
            }`}
          >
            {testResult.sent ? (
              <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="h-4.5 w-4.5 shrink-0 mt-0.5" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}
      </form>

      {/* Tracked Event Map */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="px-5 py-4 border-b border-border">
          <h2 className="font-semibold text-base text-foreground">Standard Events Reference</h2>
          <p className="text-xs text-muted-foreground">
            Customer emails and phone numbers sent via CAPI are SHA-256 hashed before leaving the server.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/40 border-b border-border text-left text-xs font-semibold text-muted-foreground">
                <th className="py-2.5 px-5">Event Name</th>
                <th className="py-2.5 px-5">Trigger</th>
                <th className="py-2.5 px-5">Deduplication Key</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {EVENT_DOCS.map((ev) => (
                <tr key={ev.name}>
                  <td className="py-2.5 px-5 font-mono text-xs font-semibold text-primary">{ev.name}</td>
                  <td className="py-2.5 px-5 text-xs text-muted-foreground">{ev.trigger}</td>
                  <td className="py-2.5 px-5 font-mono text-xs text-foreground">{ev.dedup}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default TrackingSettings;
