import { useEffect, useMemo, useRef, useState } from "react";
import { Printer, Download, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/contexts/ThemeContext";
import { useBrand } from "@/contexts/BrandContext";
import { getBrandPalette } from "@/lib/theme";
import { api } from "@/lib/api";
import { toast } from "sonner";

interface InvoiceConfig {
  store_name: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  footer_note: string;
  show_logo: boolean;
  show_tracking: boolean;
  show_notes: boolean;
}

const defaults: InvoiceConfig = {
  store_name: "Prime Cart",
  tagline: "Premium Gadgets & Tech Accessories",
  address: "Dhaka, Bangladesh",
  phone: "+880 1700-000000",
  email: "support@primecart.com",
  footer_note: "Thank you for ordering with Prime Cart.",
  show_logo: true,
  show_tracking: true,
  show_notes: true,
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeImageUrl(url: string): string {
  const trimmed = String(url || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("data:image/")) return trimmed;
  try {
    const resolved = new URL(trimmed, window.location.origin);
    if (resolved.protocol === "http:" || resolved.protocol === "https:") {
      return resolved.href;
    }
  } catch {
    // ignore
  }
  return "";
}

async function imageUrlToDataUri(rawUrl: string): Promise<string> {
  const resolved = safeImageUrl(rawUrl);
  if (!resolved) return "";
  if (resolved.startsWith("data:image/")) return resolved;

  try {
    const res = await fetch(resolved, { credentials: "same-origin" });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type.startsWith("image/") || blob.size > 0) {
        return await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () =>
            resolve(typeof reader.result === "string" && reader.result.startsWith("data:") ? reader.result : resolved);
          reader.onerror = () => resolve(resolved);
          reader.readAsDataURL(blob);
        });
      }
    }
  } catch {
    // Fallback to canvas or original absolute URL
  }

  try {
    return await new Promise<string>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(resolved), 3500);
      img.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            resolve(canvas.toDataURL("image/png"));
            return;
          }
        } catch {
          // tainted canvas fallback
        }
        resolve(resolved);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(resolved);
      };
      img.src = resolved;
    });
  } catch {
    return resolved;
  }
}

async function waitForImagesInContainer(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll("img"));
  if (imgs.length === 0) return;

  await Promise.race([
    Promise.all(
      imgs.map((img) => {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
        });
      })
    ),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);
}

const OrderInvoice = ({ order }: { order: any }) => {
  const { brandColor } = useTheme();
  const { resolvedLogoSrc: logoUrl } = useBrand();
  const palette = useMemo(() => getBrandPalette(brandColor), [brandColor]);
  const [config, setConfig] = useState<InvoiceConfig>(defaults);
  const [productImageMap, setProductImageMap] = useState<Record<string, string>>({});
  const [embeddedLogo, setEmbeddedLogo] = useState<string>("");
  const [embeddedItemImages, setEmbeddedItemImages] = useState<string[]>([]);
  const [assetsReady, setAssetsReady] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const printCleanupTimer = useRef<number | null>(null);

  const items: any[] = Array.isArray(order.items) ? order.items : [];

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=invoice_settings")
      .then((res) => {
        if (res.invoice_settings) setConfig({ ...defaults, ...res.invoice_settings });
      })
      .catch(() => {});
  }, []);

  // Fallback image lookup for any order items missing an image URL
  useEffect(() => {
    const needsLookup = items.some((it) => !it.image && (it.product_id || it.id || it.slug));
    if (!needsLookup) return;
    api<any[]>("/api/products?limit=500")
      .then((list) => {
        if (!Array.isArray(list)) return;
        const map: Record<string, string> = {};
        for (const p of list) {
          const first = Array.isArray(p.images) && p.images[0] ? String(p.images[0]) : "";
          if (first) {
            if (p.id) map[String(p.id)] = first;
            if (p.slug) map[String(p.slug)] = first;
          }
        }
        setProductImageMap(map);
      })
      .catch(() => {});
  }, [order.id]);

  const getItemImage = (it: any): string => {
    return (
      String(it.image || "") ||
      productImageMap[String(it.product_id || "")] ||
      productImageMap[String(it.id || "")] ||
      productImageMap[String(it.slug || "")] ||
      ""
    );
  };

  // Eagerly embed logo & product images so Print Invoice triggers immediately with valid assets
  useEffect(() => {
    let cancelled = false;
    setAssetsReady(false);
    Promise.all([
      config.show_logo !== false ? imageUrlToDataUri(logoUrl) : Promise.resolve(""),
      ...items.map((it) => imageUrlToDataUri(getItemImage(it))),
    ])
      .then(([logoData, ...itemImgs]) => {
        if (cancelled) return;
        setEmbeddedLogo(logoData);
        setEmbeddedItemImages(itemImgs);
        setAssetsReady(true);
      })
      .catch(() => {
        if (!cancelled) setAssetsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [order.id, logoUrl, config.show_logo, productImageMap]);

  useEffect(() => {
    return () => {
      if (printCleanupTimer.current) {
        window.clearTimeout(printCleanupTimer.current);
      }
    };
  }, []);

  const addr = order.shipping_address || {};
  const deliveryZone = addr.area === "outside_dhaka" ? "Outside Dhaka" : "Inside Dhaka";

  const getLatestAssets = async () => {
    if (assetsReady && (embeddedLogo || config.show_logo === false)) {
      return { logo: embeddedLogo, itemImages: embeddedItemImages };
    }
    const [logo, ...itemImages] = await Promise.all([
      config.show_logo !== false ? imageUrlToDataUri(logoUrl) : Promise.resolve(""),
      ...items.map((it) => imageUrlToDataUri(getItemImage(it))),
    ]);
    setEmbeddedLogo(logo);
    setEmbeddedItemImages(itemImages);
    setAssetsReady(true);
    return { logo, itemImages };
  };

  const buildInvoiceInnerHtml = (logoData: string, itemImages: string[]) => {
    const brandHex = palette.hex;
    const rowsHtml = items
      .map((it, idx) => {
        const variants = [
          it.size ? `Size: ${escapeHtml(it.size)}` : "",
          it.color ? `Color: ${escapeHtml(it.color)}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const qty = Number(it.quantity || 1);
        const price = Number(it.price || 0);
        const imgSrc = itemImages[idx] || safeImageUrl(getItemImage(it));
        return `
          <tr>
            <td>
              <div class="pc-item-row">
                ${
                  imgSrc
                    ? `<img class="pc-item-thumb" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(it.name)}" />`
                    : `<div class="pc-item-thumb-empty">No Img</div>`
                }
                <div>
                  <div class="pc-item-name">${escapeHtml(it.name)}</div>
                  ${variants ? `<div class="pc-item-variant">${variants}</div>` : ""}
                </div>
              </div>
            </td>
            <td class="pc-num">${qty}</td>
            <td class="pc-num">৳${price.toLocaleString()}</td>
            <td class="pc-num pc-bold">৳${(price * qty).toLocaleString()}</td>
          </tr>
        `;
      })
      .join("");

    const logoSrc = logoData || safeImageUrl(logoUrl);

    return `
      <div class="pc-sheet" style="border-top: 5px solid ${escapeHtml(brandHex)};">
        <div class="pc-top">
          <div>
            <div class="pc-brand">
              ${
                config.show_logo !== false && logoSrc
                  ? `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(config.store_name)}" />`
                  : ""
              }
              <div>
                <h1>${escapeHtml(config.store_name)}</h1>
                <p>${escapeHtml(config.tagline)}</p>
              </div>
            </div>
            <p class="pc-contact">
              ${escapeHtml(config.address)}${config.phone ? ` · ${escapeHtml(config.phone)}` : ""}${config.email ? ` · ${escapeHtml(config.email)}` : ""}
            </p>
          </div>
          <div class="pc-meta">
            <div class="pc-inv-label" style="color: ${escapeHtml(brandHex)};">Order Invoice</div>
            <div class="pc-order-no">${escapeHtml(order.order_number)}</div>
            <div>Date: ${escapeHtml(new Date(order.created_at).toLocaleDateString())}</div>
            <div style="text-transform:capitalize;">Status: <strong>${escapeHtml(order.order_status)}</strong></div>
            ${config.show_tracking && order.tracking_code ? `<div>Tracking: <strong>${escapeHtml(order.tracking_code)}</strong></div>` : ""}
          </div>
        </div>

        <div class="pc-grid">
          <div>
            <div class="pc-section-title">Customer Information</div>
            <div><strong>${escapeHtml(addr.name || "Customer")}</strong></div>
            ${order.guest_phone || addr.phone ? `<div>${escapeHtml(order.guest_phone || addr.phone)}</div>` : ""}
            ${order.guest_email || addr.email ? `<div>${escapeHtml(order.guest_email || addr.email)}</div>` : ""}
          </div>
          <div>
            <div class="pc-section-title">Delivery Information</div>
            <div><strong>${escapeHtml(deliveryZone)}</strong></div>
            <div>${escapeHtml(addr.address || "—")}${addr.city ? `, ${escapeHtml(addr.city)}` : ""}</div>
            ${order.courier_status ? `<div style="text-transform:capitalize;">Courier: ${escapeHtml(order.courier_status)}</div>` : ""}
          </div>
        </div>

        <table class="pc-table">
          <thead>
            <tr>
              <th>Product Details</th>
              <th class="pc-num">Qty</th>
              <th class="pc-num">Unit Price</th>
              <th class="pc-num">Total</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div class="pc-totals">
          <div class="pc-totals-box">
            <div class="pc-totals-row"><span>Subtotal</span><span>৳${Number(order.subtotal || 0).toLocaleString()}</span></div>
            ${
              Number(order.discount_amount || 0) > 0
                ? `<div class="pc-totals-row pc-discount"><span>Discount${order.coupon_code ? ` (${escapeHtml(order.coupon_code)})` : ""}</span><span>−৳${Number(order.discount_amount).toLocaleString()}</span></div>`
                : ""
            }
            <div class="pc-totals-row"><span>Delivery (${escapeHtml(deliveryZone)})</span><span>৳${Number(order.delivery_charge || 0).toLocaleString()}</span></div>
            <div class="pc-totals-row pc-grand" style="border-top: 2px solid ${escapeHtml(brandHex)}; color: ${escapeHtml(brandHex)};">
              <span>Total</span>
              <span>৳${Number(order.total || 0).toLocaleString()}</span>
            </div>
          </div>
        </div>

        ${config.show_notes && order.notes ? `<div class="pc-notes"><strong>Order Note:</strong> ${escapeHtml(order.notes)}</div>` : ""}

        <div class="pc-footer">${escapeHtml(config.footer_note)}</div>
      </div>
    `;
  };

  const getInvoiceCss = () => `
    .pc-sheet * { box-sizing: border-box; }
    .pc-sheet {
      max-width: 780px;
      margin: 0 auto;
      border: 1px solid #e7e5e4;
      border-radius: 10px;
      padding: 28px 32px;
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #1c1917;
      background: #ffffff;
    }
    .pc-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      padding-bottom: 18px;
      border-bottom: 1px solid #e7e5e4;
    }
    .pc-brand { display: flex; align-items: center; gap: 12px; }
    .pc-brand img { height: 48px; width: auto; max-width: 140px; object-fit: contain; display: block; }
    .pc-brand h1 { margin: 0; font-size: 20px; font-weight: 800; color: #1c1917; }
    .pc-brand p { margin: 2px 0 0; font-size: 12px; color: #57534e; }
    .pc-contact { margin: 8px 0 0; font-size: 11px; color: #78716c; }
    .pc-meta { text-align: right; font-size: 12px; line-height: 1.55; }
    .pc-inv-label { font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; font-weight: 700; }
    .pc-order-no { font-size: 15px; font-weight: 700; color: #1c1917; }
    .pc-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      padding: 18px 0;
      border-bottom: 1px solid #e7e5e4;
      font-size: 13px;
      line-height: 1.5;
    }
    .pc-section-title {
      font-size: 10px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #78716c;
      font-weight: 700;
      margin: 0 0 6px;
    }
    .pc-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 18px;
      font-size: 13px;
    }
    .pc-table th {
      text-align: left;
      padding: 10px 8px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #57534e;
      background: #fafaf9;
      border-bottom: 2px solid #e7e5e4;
    }
    .pc-table td {
      padding: 11px 8px;
      border-bottom: 1px solid #f5f5f4;
      vertical-align: middle;
    }
    .pc-item-row { display: flex; align-items: center; gap: 10px; }
    .pc-item-thumb {
      width: 44px;
      height: 44px;
      border-radius: 6px;
      object-fit: cover;
      border: 1px solid #e7e5e4;
      flex-shrink: 0;
      display: block;
    }
    .pc-item-thumb-empty {
      width: 44px;
      height: 44px;
      border-radius: 6px;
      border: 1px solid #e7e5e4;
      background: #fafaf9;
      color: #a8a29e;
      font-size: 9px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .pc-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pc-bold { font-weight: 700; }
    .pc-item-name { font-weight: 600; color: #1c1917; }
    .pc-item-variant { font-size: 11px; color: #78716c; margin-top: 2px; }
    .pc-totals { margin-top: 18px; display: flex; justify-content: flex-end; }
    .pc-totals-box { width: 250px; font-size: 13px; font-variant-numeric: tabular-nums; }
    .pc-totals-row { display: flex; justify-content: space-between; padding: 5px 0; }
    .pc-discount { color: #15803d; }
    .pc-grand {
      margin-top: 6px;
      padding-top: 10px;
      font-size: 16px;
      font-weight: 800;
    }
    .pc-notes {
      margin-top: 18px;
      padding: 12px 14px;
      border-radius: 8px;
      background: #fafaf9;
      border: 1px solid #e7e5e4;
      font-size: 12px;
      color: #44403c;
    }
    .pc-footer {
      margin-top: 22px;
      padding-top: 14px;
      border-top: 1px solid #e7e5e4;
      text-align: center;
      font-size: 12px;
      color: #78716c;
    }
    @media print {
      @page { margin: 12mm; size: auto; }
      .pc-sheet {
        border: none !important;
        border-radius: 0 !important;
        padding: 16px 20px !important;
        max-width: 100% !important;
        box-shadow: none !important;
      }
      .pc-sheet * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  `;

  const buildStandaloneHtml = (logoData: string, itemImages: string[]) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Invoice ${escapeHtml(order.order_number)}</title>
  <style>
    body { margin: 0; padding: 28px; background: #ffffff; }
    ${getInvoiceCss()}
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  ${buildInvoiceInnerHtml(logoData, itemImages)}
</body>
</html>`;

  const cleanupPrintMount = () => {
    document.body.classList.remove("prime-cart-printing");
    document.getElementById("prime-cart-print-mount")?.remove();
    document.getElementById("prime-cart-print-style")?.remove();
    setPrinting(false);
  };

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const { logo, itemImages } = await getLatestAssets();

      // Remove any previous mount
      document.getElementById("prime-cart-print-mount")?.remove();
      document.getElementById("prime-cart-print-style")?.remove();

      // Inject scoped stylesheet directly into <head>
      const styleEl = document.createElement("style");
      styleEl.id = "prime-cart-print-style";
      styleEl.textContent = getInvoiceCss();
      document.head.appendChild(styleEl);

      // Mount invoice directly under document.body (outside Radix Dialog transforms/overflow)
      const mount = document.createElement("div");
      mount.id = "prime-cart-print-mount";
      mount.innerHTML = buildInvoiceInnerHtml(logo, itemImages);
      document.body.appendChild(mount);

      // Wait until logo & all product images have finished decoding
      await waitForImagesInContainer(mount);

      // Activate clean print mode (hides all other body children during @media print)
      document.body.classList.add("prime-cart-printing");

      const handleAfterPrint = () => {
        window.removeEventListener("afterprint", handleAfterPrint);
        cleanupPrintMount();
      };
      window.addEventListener("afterprint", handleAfterPrint);

      // Trigger native browser print dialog on top window (works across Chrome, Safari, Firefox, Edge & iframes)
      window.requestAnimationFrame(() => {
        try {
          window.focus();
          window.print();
        } catch {
          toast.error("Print dialog was blocked by the browser. Please use Download Invoice.");
          cleanupPrintMount();
          return;
        }
        // Fallback cleanup if browser doesn't emit afterprint
        if (printCleanupTimer.current) window.clearTimeout(printCleanupTimer.current);
        printCleanupTimer.current = window.setTimeout(() => {
          window.removeEventListener("afterprint", handleAfterPrint);
          cleanupPrintMount();
        }, 45000);
      });
    } catch {
      cleanupPrintMount();
      toast.error("Unable to launch print preview. Please use Download Invoice instead.");
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { logo, itemImages } = await getLatestAssets();
      const html = buildStandaloneHtml(logo, itemImages);
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `PrimeCart-Invoice-${String(order.order_number || "order").replace(/[^a-zA-Z0-9_-]/g, "")}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast.success("Invoice downloaded with embedded logo and product images");
    } catch {
      toast.error("Could not download invoice");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2 print:hidden">
        <Button size="sm" variant="outline" onClick={handleDownload} disabled={downloading} className="gap-1.5">
          <Download className="h-4 w-4" /> {downloading ? "Preparing file..." : "Download Invoice"}
        </Button>
        <Button
          size="sm"
          onClick={handlePrint}
          disabled={printing}
          className="gap-1.5 bg-primary hover:bg-accent text-primary-foreground"
        >
          <Printer className="h-4 w-4" /> {printing ? "Opening print..." : "Print Invoice"}
        </Button>
      </div>

      <div
        id="printable-invoice"
        className="border border-stone-200 rounded-xl p-6 bg-white text-stone-900 space-y-5"
        style={{ borderTop: `4px solid ${palette.hex}` }}
      >
        <div className="flex flex-wrap justify-between items-start gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3">
              {config.show_logo !== false && (
                <img
                  src={embeddedLogo || logoUrl}
                  alt={config.store_name}
                  referrerPolicy="no-referrer"
                  className="h-11 w-auto object-contain"
                />
              )}
              <div>
                <h2 className="font-bold text-xl leading-tight">{config.store_name}</h2>
                <p className="text-xs text-stone-500">{config.tagline}</p>
              </div>
            </div>
            <p className="text-xs text-stone-500">
              {config.address}{config.phone ? ` · ${config.phone}` : ""}{config.email ? ` · ${config.email}` : ""}
            </p>
          </div>
          <div className="text-right text-xs space-y-1 tabular-nums">
            <p className="text-[10px] font-bold uppercase tracking-wider text-primary">Order Invoice</p>
            <p className="font-bold text-base text-stone-900">{order.order_number}</p>
            <p className="text-stone-500">{new Date(order.created_at).toLocaleDateString()}</p>
            <p className="capitalize font-medium">Status: {order.order_status}</p>
            {order.source_label && (
              <p className="text-stone-600">Source: {order.source_label}</p>
            )}
            {config.show_tracking && order.tracking_code && (
              <p className="font-medium">Tracking: {order.tracking_code}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border-b border-stone-200 pb-4">
          <div className="space-y-0.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Customer Information</p>
            <p className="font-semibold">{addr.name || "Customer"}</p>
            {(order.guest_phone || addr.phone) && <p className="text-stone-600">{order.guest_phone || addr.phone}</p>}
            {(order.guest_email || addr.email) && <p className="text-stone-600">{order.guest_email || addr.email}</p>}
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Delivery Information</p>
            <p className="font-semibold">{deliveryZone}</p>
            <p className="text-stone-600">{addr.address || "—"}{addr.city ? `, ${addr.city}` : ""}</p>
            {order.courier_status && <p className="text-stone-600 capitalize">Courier: {order.courier_status}</p>}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b-2 border-stone-200 bg-stone-50 text-left text-xs text-stone-500">
                <th className="py-2.5 px-2">Product Details</th>
                <th className="py-2.5 px-2 text-right">Qty</th>
                <th className="py-2.5 px-2 text-right">Unit Price</th>
                <th className="py-2.5 px-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {items.map((it, i) => {
                const img = embeddedItemImages[i] || getItemImage(it);
                return (
                  <tr key={i} className="border-b border-stone-100">
                    <td className="py-2.5 px-2">
                      <div className="flex items-center gap-2.5">
                        {img ? (
                          <img
                            src={img}
                            alt={it.name}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 rounded-md object-cover border border-stone-200 shrink-0"
                          />
                        ) : (
                          <div className="h-10 w-10 rounded-md bg-stone-100 border border-stone-200 flex items-center justify-center shrink-0">
                            <Package className="h-4 w-4 text-stone-400" />
                          </div>
                        )}
                        <div>
                          <div className="font-medium text-stone-900">{it.name}</div>
                          {(it.size || it.color) && (
                            <div className="text-xs text-stone-500">
                              {[it.size ? `Size: ${it.size}` : null, it.color ? `Color: ${it.color}` : null].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right">{it.quantity}</td>
                    <td className="py-2.5 px-2 text-right">৳{Number(it.price).toLocaleString()}</td>
                    <td className="py-2.5 px-2 text-right font-semibold">৳{(Number(it.price) * Number(it.quantity)).toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end">
          <div className="w-60 space-y-1.5 text-sm tabular-nums">
            <div className="flex justify-between"><span>Subtotal</span><span>৳{Number(order.subtotal || 0).toLocaleString()}</span></div>
            {Number(order.discount_amount || 0) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount{order.coupon_code ? ` (${order.coupon_code})` : ""}</span>
                <span>−৳{Number(order.discount_amount).toLocaleString()}</span>
              </div>
            )}
            <div className="flex justify-between"><span>Delivery ({deliveryZone})</span><span>৳{Number(order.delivery_charge || 0).toLocaleString()}</span></div>
            <div
              className="flex justify-between font-bold text-base pt-2"
              style={{ borderTop: `2px solid ${palette.hex}`, color: palette.hex }}
            >
              <span>Total</span>
              <span>৳{Number(order.total || 0).toLocaleString()}</span>
            </div>
          </div>
        </div>

        {config.show_notes && order.notes && (
          <div className="text-xs text-stone-700 bg-stone-50 border border-stone-200 rounded-lg p-3">
            <strong>Order Note:</strong> {order.notes}
          </div>
        )}

        <p className="text-xs text-center text-stone-500 pt-2 border-t border-stone-200">{config.footer_note}</p>
      </div>
    </div>
  );
};

export default OrderInvoice;
