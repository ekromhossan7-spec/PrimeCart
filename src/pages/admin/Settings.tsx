import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Palette, RotateCcw, Truck, ArrowRight, KeyRound } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import SingleImageUpload from "@/components/admin/SingleImageUpload";
import { useTheme } from "@/contexts/ThemeContext";
import { useBrand, DEFAULT_STORE_NAME, DEFAULT_TAGLINE } from "@/contexts/BrandContext";
import { DEFAULT_BRAND_COLOR, getBrandPalette, normalizeHex } from "@/lib/theme";
import { api } from "@/lib/api";
import { toast } from "sonner";

const PRESET_COLORS = [
  { label: "Prime Cart Plum", hex: "#700151" },
  { label: "Royal Burgundy", hex: "#6b0f2a" },
  { label: "Deep Indigo", hex: "#2d1f70" },
  { label: "Midnight Navy", hex: "#13315c" },
  { label: "Emerald Pine", hex: "#065f46" },
  { label: "Slate Charcoal", hex: "#27272a" },
];

const AdminSettings = () => {
  const { brandColor, setBrandColor } = useTheme();
  const { storeName, tagline, logoUrl, setBrandConfig } = useBrand();
  const [selectedColor, setSelectedColor] = useState(brandColor);
  const [savingTheme, setSavingTheme] = useState(false);

  const [header, setHeader] = useState({ store_name: storeName || DEFAULT_STORE_NAME, tagline: tagline || DEFAULT_TAGLINE, logo_url: logoUrl });
  const [footer, setFooter] = useState({ store_name: "Prime Cart", description: "", email: "", phone: "", address: "", copyright: "Prime Cart. All rights reserved." });
  const [invoice, setInvoice] = useState({ store_name: "Prime Cart", tagline: "", address: "", phone: "", email: "", footer_note: "", show_tracking: true, show_notes: true });

  useEffect(() => {
    setSelectedColor(brandColor);
  }, [brandColor]);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=header_settings,footer_settings,invoice_settings,theme_settings")
      .then((res) => {
        if (res.header_settings) setHeader((p) => ({ ...p, ...res.header_settings }));
        if (res.footer_settings) setFooter((p) => ({ ...p, ...res.footer_settings }));
        if (res.invoice_settings) setInvoice((p) => ({ ...p, ...res.invoice_settings }));
        if (res.theme_settings?.brand_color) {
          const normalized = normalizeHex(res.theme_settings.brand_color);
          setSelectedColor(normalized);
        }
      })
      .catch(() => {});
  }, []);

  const previewColor = (hex: string) => {
    setSelectedColor(hex);
    if (/^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
      setBrandColor(hex.trim(), false);
    }
  };

  const saveTheme = async (colorToSave?: string) => {
    const raw = (colorToSave ?? selectedColor).trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(raw) && !/^#[0-9a-fA-F]{3}$/.test(raw)) {
      toast.error("Enter a valid HEX color like #700151");
      return;
    }
    const normalized = normalizeHex(raw);
    setSavingTheme(true);
    try {
      await api("/api/admin/settings/theme_settings", {
        method: "PUT",
        body: JSON.stringify({ value: { brand_color: normalized } }),
      });
      setSelectedColor(normalized);
      setBrandColor(normalized, true);
      toast.success(`Brand color updated to ${normalized.toUpperCase()}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save brand color");
    } finally {
      setSavingTheme(false);
    }
  };

  const save = async (key: string, value: unknown) => {
    try {
      const payload =
        key === "header_settings" && value && typeof value === "object"
          ? { ...(value as Record<string, unknown>), updated_at_ts: Date.now() }
          : value;
      await api(`/api/admin/settings/${key}`, { method: "PUT", body: JSON.stringify({ value: payload }) });
      if (key === "header_settings" && value && typeof value === "object") {
        const hs = value as { store_name?: string; tagline?: string; logo_url?: string };
        setBrandConfig({ storeName: hs.store_name, tagline: hs.tagline, logoUrl: hs.logo_url }, true);
      }
      toast.success("Settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings");
    }
  };

  const previewPalette = getBrandPalette(selectedColor);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display font-bold text-2xl">Store Settings</h1>
        <p className="text-sm text-muted-foreground">Manage brand color, header branding, footer contact details, and invoice layout.</p>
      </div>

      {/* Dynamic Brand Color Settings */}
      <Card className="p-6 border-border space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-secondary text-primary flex items-center justify-center border border-primary/15 shrink-0">
              <Palette className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="font-semibold text-base">Brand Color &amp; Theme</h2>
              <p className="text-xs text-muted-foreground">
                Controls hero overlays, official delivery tags, gradient buttons, footer, cart accents, invoices, and admin highlights.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => previewColor(DEFAULT_BRAND_COLOR)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset ({DEFAULT_BRAND_COLOR.toUpperCase()})
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div className="space-y-1.5">
            <Label htmlFor="brand-color-hex">Primary Brand Color</Label>
            <div className="flex gap-2">
              <input
                type="color"
                aria-label="Pick brand color"
                value={/^#[0-9a-fA-F]{6}$/.test(selectedColor) ? selectedColor : DEFAULT_BRAND_COLOR}
                onChange={(e) => previewColor(e.target.value)}
                className="h-10 w-14 rounded-md border border-input bg-background p-1 cursor-pointer shrink-0"
              />
              <Input
                id="brand-color-hex"
                value={selectedColor}
                onChange={(e) => previewColor(e.target.value)}
                placeholder="#700151"
                className="font-mono uppercase"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {PRESET_COLORS.map((preset) => {
              const active = normalizeHex(selectedColor) === preset.hex;
              return (
                <button
                  key={preset.hex}
                  type="button"
                  title={`${preset.label} (${preset.hex})`}
                  onClick={() => previewColor(preset.hex)}
                  className={`h-8 w-8 rounded-full border-2 transition-transform hover:scale-110 ${
                    active ? "border-foreground ring-2 ring-primary/30 scale-110" : "border-white shadow-xs"
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              );
            })}
          </div>
        </div>

        {/* Live Preview */}
        <div
          className="rounded-xl border border-border p-4 flex flex-wrap items-center gap-3"
          style={{ backgroundImage: previewPalette.pageGradient }}
        >
          <span
            className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border"
            style={{
              backgroundColor: `rgba(${previewPalette.rgbString}, 0.85)`,
              borderColor: `rgba(${previewPalette.lightRgb.join(",")}, 0.6)`,
              color: previewPalette.fgHex,
            }}
          >
            Prime Cart Official Delivery
          </span>
          <span
            className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium border"
            style={{
              backgroundColor: `rgba(${previewPalette.rgbString}, 0.14)`,
              borderColor: `rgba(${previewPalette.rgbString}, 0.35)`,
              color: previewPalette.hex,
            }}
          >
            Hero Tag Preview
          </span>
          <span
            className="inline-flex items-center px-4 py-1.5 rounded-lg text-xs font-semibold shadow-sm"
            style={{
              backgroundImage: `linear-gradient(135deg, ${previewPalette.hex} 0%, ${previewPalette.lightHex} 100%)`,
              color: previewPalette.fgHex,
            }}
          >
            Gradient Button
          </span>
        </div>

        <Button onClick={() => saveTheme()} disabled={savingTheme}>
          {savingTheme ? "Saving..." : "Save Brand Color"}
        </Button>
      </Card>

      <Card className="p-6 border-border space-y-4">
        <h2 className="font-semibold text-base">Header & Branding</h2>
        <p className="text-xs text-muted-foreground">
          Logo, brand name, and slogan automatically synchronize across the Storefront, Login, Admin Dashboard, and Invoices.
        </p>
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><Label>Store Name</Label><Input value={header.store_name} onChange={(e) => setHeader({ ...header, store_name: e.target.value })} placeholder="Prime Cart" /></div>
            <div><Label>Brand Slogan / Subtitle</Label><Input value={header.tagline} onChange={(e) => setHeader({ ...header, tagline: e.target.value })} placeholder="Shop Smart. Live Better." /></div>
          </div>
          <div><Label>Brand Logo</Label><SingleImageUpload image={header.logo_url} onChange={(logo_url) => setHeader({ ...header, logo_url })} /></div>
        </div>
        <Button onClick={() => save("header_settings", header)}>Save Header Settings</Button>
      </Card>

      <Card className="p-6 border-border space-y-4">
        <h2 className="font-semibold text-base">Footer Details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><Label>Store Name</Label><Input value={footer.store_name} onChange={(e) => setFooter({ ...footer, store_name: e.target.value })} /></div>
          <div><Label>Phone</Label><Input value={footer.phone} onChange={(e) => setFooter({ ...footer, phone: e.target.value })} /></div>
          <div><Label>Email</Label><Input value={footer.email} onChange={(e) => setFooter({ ...footer, email: e.target.value })} /></div>
          <div><Label>Address</Label><Input value={footer.address} onChange={(e) => setFooter({ ...footer, address: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Description</Label><Textarea value={footer.description} onChange={(e) => setFooter({ ...footer, description: e.target.value })} rows={2} /></div>
          <div className="sm:col-span-2"><Label>Copyright Line</Label><Input value={footer.copyright} onChange={(e) => setFooter({ ...footer, copyright: e.target.value })} /></div>
        </div>
        <Button onClick={() => save("footer_settings", footer)}>Save Footer Settings</Button>
      </Card>

      <Card className="p-6 border-border space-y-4">
        <h2 className="font-semibold text-base">Invoice Layout</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><Label>Store Name</Label><Input value={invoice.store_name} onChange={(e) => setInvoice({ ...invoice, store_name: e.target.value })} /></div>
          <div><Label>Tagline</Label><Input value={invoice.tagline} onChange={(e) => setInvoice({ ...invoice, tagline: e.target.value })} /></div>
          <div><Label>Phone</Label><Input value={invoice.phone} onChange={(e) => setInvoice({ ...invoice, phone: e.target.value })} /></div>
          <div><Label>Address</Label><Input value={invoice.address} onChange={(e) => setInvoice({ ...invoice, address: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Footer Note</Label><Input value={invoice.footer_note} onChange={(e) => setInvoice({ ...invoice, footer_note: e.target.value })} /></div>
        </div>
        <div className="flex flex-wrap gap-6 pt-1">
          <div className="flex items-center gap-2"><Switch checked={invoice.show_tracking} onCheckedChange={(v) => setInvoice({ ...invoice, show_tracking: v })} /><Label>Show Tracking Code</Label></div>
          <div className="flex items-center gap-2"><Switch checked={invoice.show_notes} onCheckedChange={(v) => setInvoice({ ...invoice, show_notes: v })} /><Label>Show Order Notes</Label></div>
        </div>
        <Button onClick={() => save("invoice_settings", invoice)}>Save Invoice Settings</Button>
      </Card>

      <Card className="p-6 border-border flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="h-10 w-10 rounded-xl bg-secondary text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Truck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-semibold text-base">Delivery System Integrations</h2>
            <p className="text-xs text-muted-foreground">
              Add and manage Steadfast, Pathao, RedX, or custom courier APIs with encrypted credentials.
            </p>
          </div>
        </div>
        <Button asChild variant="outline" className="gap-1.5">
          <Link to="/admin/delivery-systems">
            Manage Providers <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </Card>

      <Card className="p-6 border-border flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="h-10 w-10 rounded-xl bg-secondary text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <KeyRound className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-semibold text-base">OTP &amp; Account Recovery</h2>
            <p className="text-xs text-muted-foreground">
              Configure SMS &amp; email OTP gateways, expiration time, resend cooldown, and max attempts.
            </p>
          </div>
        </div>
        <Button asChild variant="outline" className="gap-1.5">
          <Link to="/admin/otp-settings">
            Configure OTP <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </Card>
    </div>
  );
};

export default AdminSettings;
