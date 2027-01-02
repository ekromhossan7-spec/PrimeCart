import { useEffect, useState } from "react";
import {
  Truck,
  Plus,
  Pencil,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  KeyRound,
  Star,
  RefreshCw,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toast } from "sonner";

type ProviderType = "steadfast" | "pathao" | "redx" | "custom";

interface DeliveryProvider {
  id: string;
  name: string;
  provider_type: ProviderType;
  api_base_url: string;
  has_api_key: boolean;
  api_key_masked: string;
  has_secret_key: boolean;
  secret_key_masked: string;
  extra_config_keys: string[];
  enabled: boolean;
  is_default: boolean;
  last_verified_at: string | null;
  last_verify_status: string | null;
  created_at: string;
  updated_at: string;
}

interface ExtraFieldRow {
  key: string;
  value: string;
}

const PROVIDER_META: Record<
  ProviderType,
  { label: string; defaultUrl: string; apiKeyLabel: string; secretLabel: string; hint: string; suggestedKeys: string[] }
> = {
  steadfast: {
    label: "Steadfast Courier",
    defaultUrl: "https://portal.packzy.com/api/v1",
    apiKeyLabel: "API Key",
    secretLabel: "Secret Key",
    hint: "Supports single & bulk dispatch, tracking status sync, and live balance verification.",
    suggestedKeys: [],
  },
  pathao: {
    label: "Pathao Courier",
    defaultUrl: "https://api-hermes.pathao.com",
    apiKeyLabel: "Client ID (API Key)",
    secretLabel: "Client Secret (Secret Key)",
    hint: "Add extra fields: username, password, store_id (and optional default_city_id, default_zone_id).",
    suggestedKeys: ["username", "password", "store_id"],
  },
  redx: {
    label: "RedX",
    defaultUrl: "https://openapi.redx.com.bd/v1.0.0-beta",
    apiKeyLabel: "API Access Token",
    secretLabel: "Secret Key (optional)",
    hint: "Optionally add extra field: default_area_id, default_weight.",
    suggestedKeys: ["default_area_id"],
  },
  custom: {
    label: "Custom REST Provider",
    defaultUrl: "",
    apiKeyLabel: "API Key / Token",
    secretLabel: "Secret Key (optional)",
    hint: "Optional extra fields: create_order_path, status_path, verify_path, auth_header, auth_prefix.",
    suggestedKeys: ["create_order_path", "status_path", "verify_path"],
  },
};

const RESERVED_ENV_KEYS = new Set([
  "CREDENTIAL_ENCRYPTION_KEY",
  "TURSO_DATABASE_URL",
  "TURSO_AUTH_TOKEN",
  "RESEND_API_KEY",
  "STEADFAST_API_KEY",
  "STEADFAST_SECRET_KEY",
]);

const EMPTY_FORM = {
  id: "",
  name: "",
  provider_type: "steadfast" as ProviderType,
  api_base_url: PROVIDER_META.steadfast.defaultUrl,
  api_key: "",
  secret_key: "",
  enabled: true,
  is_default: false,
  has_api_key: false,
  has_secret_key: false,
  api_key_masked: "",
  secret_key_masked: "",
  existing_extra_keys: [] as string[],
};

const AdminDeliverySystems = () => {
  const [providers, setProviders] = useState<DeliveryProvider[]>([]);
  const [encryptionConfigured, setEncryptionConfigured] = useState(true);
  const [envSteadfastAvailable, setEnvSteadfastAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [extraFields, setExtraFields] = useState<ExtraFieldRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const loadProviders = async () => {
    setLoading(true);
    try {
      const res = await api<{
        providers: DeliveryProvider[];
        encryption_configured: boolean;
        env_steadfast_available: boolean;
      }>("/api/admin/delivery-systems");
      setProviders(Array.isArray(res.providers) ? res.providers : []);
      setEncryptionConfigured(Boolean(res.encryption_configured));
      setEnvSteadfastAvailable(Boolean(res.env_steadfast_available));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load delivery systems");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProviders();
  }, []);

  const openAdd = () => {
    setForm({
      ...EMPTY_FORM,
      is_default: providers.length === 0,
    });
    setExtraFields([]);
    setDialogOpen(true);
  };

  const openEdit = (p: DeliveryProvider) => {
    setForm({
      id: p.id,
      name: p.name,
      provider_type: p.provider_type,
      api_base_url: p.api_base_url || PROVIDER_META[p.provider_type].defaultUrl,
      api_key: "",
      secret_key: "",
      enabled: p.enabled,
      is_default: p.is_default,
      has_api_key: p.has_api_key,
      has_secret_key: p.has_secret_key,
      api_key_masked: p.api_key_masked,
      secret_key_masked: p.secret_key_masked,
      existing_extra_keys: p.extra_config_keys || [],
    });
    setExtraFields([]);
    setDialogOpen(true);
  };

  const handleTypeChange = (nextType: ProviderType) => {
    const meta = PROVIDER_META[nextType];
    setForm((prev) => ({
      ...prev,
      provider_type: nextType,
      api_base_url: meta.defaultUrl,
    }));
    if (!form.id && meta.suggestedKeys.length > 0) {
      setExtraFields(meta.suggestedKeys.map((k) => ({ key: k, value: "" })));
    } else if (!form.id) {
      setExtraFields([]);
    }
  };

  const addExtraField = () => {
    setExtraFields((prev) => [...prev, { key: "", value: "" }]);
  };

  const updateExtraField = (index: number, field: "key" | "value", val: string) => {
    setExtraFields((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: val } : row)));
  };

  const removeExtraField = (index: number) => {
    setExtraFields((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Provider name is required");
      return;
    }
    if (!form.id && !form.api_key.trim()) {
      toast.error("API Key is required");
      return;
    }
    if (form.provider_type === "custom" && !form.api_base_url.trim()) {
      toast.error("API Base URL is required for custom providers");
      return;
    }

    const extraConfig: Record<string, string> = {};
    for (const row of extraFields) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && RESERVED_ENV_KEYS.has(k.toUpperCase())) {
        toast.error(
          `${k.toUpperCase()} is a server secret and cannot be saved here. Remove it and set it in Cloudflare Workers → Settings → Variables and Secrets (or app Secrets).`
        );
        return;
      }
      if (k && v) extraConfig[k] = v;
    }

    const willWriteCredentials =
      !form.id ||
      Boolean(form.api_key.trim()) ||
      Boolean(form.secret_key.trim()) ||
      Object.keys(extraConfig).length > 0;
    if (!encryptionConfigured && willWriteCredentials) {
      toast.error(
        "Set CREDENTIAL_ENCRYPTION_KEY (32+ random characters) in Cloudflare Workers → Settings → Variables and Secrets (or app Secrets), then redeploy before saving credentials."
      );
      return;
    }

    setSaving(true);
    try {
      if (form.id) {
        const body: Record<string, unknown> = {
          name: form.name.trim(),
          provider_type: form.provider_type,
          api_base_url: form.api_base_url.trim() || null,
          enabled: form.enabled,
          is_default: form.is_default,
        };
        if (form.api_key.trim()) body.api_key = form.api_key.trim();
        if (form.secret_key.trim()) body.secret_key = form.secret_key.trim();
        if (Object.keys(extraConfig).length > 0) body.extra_config = extraConfig;

        await api(`/api/admin/delivery-systems/${form.id}`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
        toast.success("Delivery system updated");
      } else {
        await api("/api/admin/delivery-systems", {
          method: "POST",
          body: JSON.stringify({
            name: form.name.trim(),
            provider_type: form.provider_type,
            api_base_url: form.api_base_url.trim() || null,
            api_key: form.api_key.trim(),
            secret_key: form.secret_key.trim() || null,
            extra_config: extraConfig,
            enabled: form.enabled,
            is_default: form.is_default,
          }),
        });
        toast.success("Delivery system added securely");
      }
      setDialogOpen(false);
      loadProviders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save delivery system");
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (p: DeliveryProvider, next: boolean) => {
    try {
      await api(`/api/admin/delivery-systems/${p.id}`, {
        method: "PUT",
        body: JSON.stringify({ enabled: next }),
      });
      toast.success(`${p.name} ${next ? "enabled" : "disabled"}`);
      loadProviders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update status");
    }
  };

  const makeDefault = async (p: DeliveryProvider) => {
    try {
      await api(`/api/admin/delivery-systems/${p.id}`, {
        method: "PUT",
        body: JSON.stringify({ is_default: true, enabled: true }),
      });
      toast.success(`${p.name} set as default delivery provider`);
      loadProviders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to set default provider");
    }
  };

  const verifyProvider = async (p: DeliveryProvider) => {
    setVerifyingId(p.id);
    try {
      const res = await api<{ ok: boolean; message?: string }>(`/api/admin/delivery-systems/${p.id}/verify`, {
        method: "POST",
      });
      if (res.ok) {
        toast.success(res.message || "Credentials verified");
      } else {
        toast.message(res.message || "Verification unavailable for this provider");
      }
      loadProviders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed");
      loadProviders();
    } finally {
      setVerifyingId(null);
    }
  };

  const removeProvider = async (p: DeliveryProvider) => {
    try {
      await api(`/api/admin/delivery-systems/${p.id}`, { method: "DELETE" });
      toast.success(`${p.name} removed`);
      loadProviders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete provider");
    }
  };

  const meta = PROVIDER_META[form.provider_type];
  const reservedExtraKey = extraFields.find((row) => RESERVED_ENV_KEYS.has(row.key.trim().toUpperCase()))?.key.trim().toUpperCase() || null;
  const hasPendingExtraValues = extraFields.some((row) => row.key.trim() && row.value.trim());
  const willWriteCredentials =
    !form.id || Boolean(form.api_key.trim()) || Boolean(form.secret_key.trim()) || hasPendingExtraValues;
  const blockedByMissingEncryption = !encryptionConfigured && willWriteCredentials;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl text-foreground">Delivery System</h1>
          <p className="text-sm text-muted-foreground">
            Connect and manage third-party courier integrations with encrypted server-side credential storage.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadProviders} disabled={loading} className="gap-1.5 bg-card">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button onClick={openAdd} className="gap-1.5 bg-primary hover:bg-accent text-primary-foreground">
            <Plus className="h-4 w-4" />
            Add Delivery System
          </Button>
        </div>
      </div>

      {!encryptionConfigured && (
        <Card className="p-4 border-amber-300 bg-amber-50/90 text-amber-950 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm space-y-1.5">
            <p className="font-semibold">Server encryption key required before saving credentials</p>
            <p className="text-xs text-amber-900/90 leading-relaxed">
              Add a random 32+ character <code className="px-1 py-0.5 rounded bg-amber-100 font-mono">CREDENTIAL_ENCRYPTION_KEY</code> as a <strong>server Secret</strong> (never inside Additional Configuration Fields):
            </p>
            <ul className="text-xs text-amber-900/90 list-disc pl-4 space-y-0.5">
              <li>
                <strong>Cloudflare Workers (live site):</strong> Dashboard → Workers &amp; Pages → your worker → Settings → Variables and Secrets → add <code className="px-1 rounded bg-amber-100 font-mono">CREDENTIAL_ENCRYPTION_KEY</code> as a Secret, then redeploy.
              </li>
              <li>
                <strong>App Preview:</strong> Settings → Secrets → add the exact same value so both environments can decrypt saved courier credentials.
              </li>
            </ul>
          </div>
        </Card>
      )}

      {envSteadfastAvailable && (
        <Card className="p-4 border-primary/20 bg-secondary/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm">
            <KeyRound className="h-4 w-4 text-primary shrink-0" />
            <span>
              <strong>Steadfast Courier (Env Fallback)</strong> is detected in server secrets and available for order dispatch even if no database provider is added.
            </span>
          </div>
        </Card>
      )}

      {/* Management Table */}
      <Card className="border-border bg-card overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Loading delivery systems...</div>
        ) : providers.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <span className="h-12 w-12 rounded-2xl bg-secondary text-primary flex items-center justify-center mx-auto border border-primary/15">
              <Truck className="h-6 w-6" />
            </span>
            <h2 className="font-semibold text-base text-foreground">No delivery providers configured</h2>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Add Steadfast, Pathao, RedX, or any custom REST courier service to dispatch orders and track delivery status directly from the Orders page.
            </p>
            <Button onClick={openAdd} size="sm" className="gap-1.5 bg-primary hover:bg-accent text-primary-foreground">
              <Plus className="h-4 w-4" /> Add Delivery System
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b border-border text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="text-left py-3.5 px-5">Provider</th>
                  <th className="text-left py-3.5 px-4">Type</th>
                  <th className="text-left py-3.5 px-4">API Credentials (Masked)</th>
                  <th className="text-left py-3.5 px-4">Verification</th>
                  <th className="text-left py-3.5 px-4">Enabled</th>
                  <th className="text-right py-3.5 px-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {providers.map((p) => (
                  <tr key={p.id} className="hover:bg-muted/25 transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{p.name}</span>
                        {p.is_default && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary text-primary border border-primary/20 text-[10px] font-semibold">
                            <Star className="h-2.5 w-2.5 fill-primary" /> Default
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate max-w-[260px] mt-0.5">{p.api_base_url}</p>
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap capitalize text-xs font-medium text-foreground">
                      {PROVIDER_META[p.provider_type]?.label || p.provider_type}
                    </td>

                    <td className="py-4 px-4 text-xs font-mono space-y-0.5">
                      <div>
                        <span className="text-muted-foreground font-sans">API: </span>
                        <span className="text-foreground">{p.has_api_key ? p.api_key_masked : "—"}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground font-sans">Secret: </span>
                        <span className="text-foreground">{p.has_secret_key ? p.secret_key_masked : "—"}</span>
                      </div>
                      {p.extra_config_keys.length > 0 && (
                        <p className="text-[10px] text-muted-foreground font-sans">
                          Extra fields: {p.extra_config_keys.join(", ")}
                        </p>
                      )}
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap text-xs">
                      {p.last_verify_status === "verified" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Verified
                        </span>
                      ) : p.last_verify_status === "failed" ? (
                        <span className="inline-flex items-center gap-1 text-destructive font-semibold">
                          <XCircle className="h-3.5 w-3.5" /> Failed
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Not checked</span>
                      )}
                      {p.last_verified_at && (
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          {new Date(p.last_verified_at).toLocaleDateString()}
                        </p>
                      )}
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap">
                      <Switch
                        checked={p.enabled}
                        onCheckedChange={(checked) => toggleEnabled(p, checked)}
                        aria-label={`Toggle ${p.name}`}
                      />
                    </td>

                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {!p.is_default && p.enabled && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 hover:text-primary"
                            title="Set as Default"
                            onClick={() => makeDefault(p)}
                          >
                            <Star className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 hover:text-primary"
                          title="Verify Credentials"
                          disabled={verifyingId === p.id}
                          onClick={() => verifyProvider(p)}
                        >
                          <ShieldCheck className={`h-4 w-4 ${verifyingId === p.id ? "animate-pulse" : ""}`} />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 hover:text-primary"
                          title="Edit Provider"
                          onClick={() => openEdit(p)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive hover:bg-destructive/10"
                          title="Delete Provider"
                          onClick={() => removeProvider(p)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add / Edit Delivery System Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit Delivery System" : "Add Delivery System"}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            {!encryptionConfigured && (
              <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 flex items-start gap-2.5 text-xs">
                <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">Server encryption key is not configured yet</p>
                  <p className="text-amber-900/90">
                    Set <code className="px-1 rounded bg-amber-100 font-mono">CREDENTIAL_ENCRYPTION_KEY</code> (32+ random characters) in <strong>Cloudflare Workers → Settings → Variables and Secrets</strong> (or app Secrets) and redeploy. Do not enter it in Additional Configuration Fields below.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ds-name">Delivery Service Provider Name *</Label>
                <Input
                  id="ds-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Steadfast Main"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="ds-type">Provider Type</Label>
                <select
                  id="ds-type"
                  value={form.provider_type}
                  onChange={(e) => handleTypeChange(e.target.value as ProviderType)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {(Object.keys(PROVIDER_META) as ProviderType[]).map((key) => (
                    <option key={key} value={key}>
                      {PROVIDER_META[key].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <p className="text-xs text-muted-foreground bg-muted/40 border border-border rounded-lg px-3 py-2">
              {meta.hint}
            </p>

            <div className="space-y-1">
              <Label htmlFor="ds-url">
                API Base URL {form.provider_type === "custom" ? "*" : "(optional)"}
              </Label>
              <Input
                id="ds-url"
                value={form.api_base_url}
                onChange={(e) => setForm({ ...form, api_base_url: e.target.value })}
                placeholder="https://api.provider.com/v1"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ds-apikey">
                  {meta.apiKeyLabel} {!form.id && "*"}
                </Label>
                <Input
                  id="ds-apikey"
                  type="password"
                  autoComplete="new-password"
                  value={form.api_key}
                  onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                  placeholder={form.id && form.has_api_key ? `Saved (${form.api_key_masked})` : "Enter API key"}
                  required={!form.id}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="ds-secret">
                  {meta.secretLabel} {form.provider_type === "steadfast" && !form.id ? "*" : ""}
                </Label>
                <Input
                  id="ds-secret"
                  type="password"
                  autoComplete="new-password"
                  value={form.secret_key}
                  onChange={(e) => setForm({ ...form, secret_key: e.target.value })}
                  placeholder={form.id && form.has_secret_key ? `Saved (${form.secret_key_masked})` : "Enter secret key"}
                  required={form.provider_type === "steadfast" && !form.id}
                />
              </div>
            </div>

            {form.id && (
              <p className="text-[11px] text-muted-foreground">
                Leave credential fields blank to keep the currently stored encrypted keys unchanged.
              </p>
            )}

            {/* Additional Encrypted Configuration Fields */}
            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label className="text-sm font-semibold">Additional Configuration Fields</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Courier-specific encrypted fields only (e.g. store_id, username). Do not enter <code className="font-mono">CREDENTIAL_ENCRYPTION_KEY</code> here. Existing keys: {form.existing_extra_keys.length > 0 ? form.existing_extra_keys.join(", ") : "none"}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={addExtraField} className="gap-1 h-8 text-xs shrink-0">
                  <Plus className="h-3.5 w-3.5" /> Add Field
                </Button>
              </div>

              {extraFields.map((row, idx) => {
                const isReserved = RESERVED_ENV_KEYS.has(row.key.trim().toUpperCase());
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex gap-2 items-center">
                      <Input
                        value={row.key}
                        onChange={(e) => updateExtraField(idx, "key", e.target.value)}
                        placeholder="Field name (e.g. store_id)"
                        className={`h-9 flex-1 font-mono text-xs ${isReserved ? "border-destructive focus-visible:ring-destructive" : ""}`}
                      />
                      <Input
                        type="password"
                        autoComplete="new-password"
                        value={row.value}
                        onChange={(e) => updateExtraField(idx, "value", e.target.value)}
                        placeholder="Value"
                        className="h-9 flex-1 text-xs"
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 text-destructive shrink-0"
                        onClick={() => removeExtraField(idx)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {isReserved && (
                      <p className="text-[11px] text-destructive">
                        <code className="font-mono">{row.key.trim().toUpperCase()}</code> is a server environment secret and cannot be saved here. Remove this row and add it under Cloudflare Workers → Settings → Variables and Secrets (or app Secrets).
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-6 py-1">
              <div className="flex items-center gap-2">
                <Switch checked={form.enabled} onCheckedChange={(enabled) => setForm({ ...form, enabled })} />
                <Label className="font-medium cursor-pointer">Enabled</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch checked={form.is_default} onCheckedChange={(is_default) => setForm({ ...form, is_default })} />
                <Label className="font-medium cursor-pointer">Default Provider</Label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving || blockedByMissingEncryption || Boolean(reservedExtraKey)}
                className="bg-primary hover:bg-accent text-primary-foreground px-5"
              >
                {saving
                  ? "Saving..."
                  : blockedByMissingEncryption
                    ? "Encryption Key Required"
                    : form.id
                      ? "Save Changes"
                      : "Add Delivery System"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminDeliverySystems;
