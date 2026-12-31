import { api } from "@/lib/api";

export type ConsentStatus = "granted" | "denied" | "unset";

export interface PublicTrackingConfig {
  enabled: boolean;
  pixel_id: string;
  ga_measurement_id: string;
  gtm_container_id: string;
  capi_enabled?: boolean;
}

export interface AttributionData {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  fbclid: string | null;
  gclid: string | null;
  referrer: string | null;
}

type TrackableEventName =
  | "page_view"
  | "product_view"
  | "add_to_cart"
  | "initiate_checkout"
  | "add_payment_info"
  | "purchase";

declare global {
  interface Window {
    fbq?: ((...args: unknown[]) => void) & { callMethod?: unknown; queue?: unknown[]; push?: unknown; loaded?: boolean; version?: string };
    _fbq?: unknown;
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const CONSENT_KEY = "pc_tracking_consent";
const ATTRIBUTION_KEY = "pc_attribution";
const VISITOR_KEY = "bgb_visitor_id";
const SESSION_KEY = "pc_session_id";
const CONSENT_EVENT = "pc:consent-changed";

let cachedConfig: PublicTrackingConfig | null = null;
let configPromise: Promise<PublicTrackingConfig> | null = null;
const loadedPixelIds = new Set<string>();
const loadedGaIds = new Set<string>();
const loadedGtmIds = new Set<string>();

export function getConsentStatus(): ConsentStatus {
  try {
    const val = localStorage.getItem(CONSENT_KEY);
    if (val === "granted" || val === "denied") return val;
    return "unset";
  } catch {
    return "unset";
  }
}

export function setConsentStatus(status: "granted" | "denied") {
  try {
    localStorage.setItem(CONSENT_KEY, status);
    window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: status }));
  } catch {
    // ignore storage errors
  }
  if (status === "granted") {
    void getTrackingConfig().then((cfg) => {
      if (cfg.enabled) {
        if (cfg.pixel_id) initPixel(cfg.pixel_id);
        if (cfg.ga_measurement_id) initGA(cfg.ga_measurement_id);
        if (cfg.gtm_container_id) initGTM(cfg.gtm_container_id);
      }
    });
  }
}

export function onConsentChange(cb: (status: ConsentStatus) => void): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent).detail;
    cb(detail === "granted" || detail === "denied" ? detail : getConsentStatus());
  };
  window.addEventListener(CONSENT_EVENT, handler);
  return () => window.removeEventListener(CONSENT_EVENT, handler);
}

export function getVisitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = `v_${crypto.randomUUID()}`;
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return "v_anonymous";
  }
}

export function getSessionId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id = `s_${crypto.randomUUID()}`;
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return "s_anonymous";
  }
}

export function getCookie(name: string): string | null {
  try {
    const prefix = `${encodeURIComponent(name)}=`;
    const parts = document.cookie.split(";");
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function generateEventId(prefix = "evt"): string {
  try {
    return `${prefix}_${crypto.randomUUID()}`;
  } catch {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function captureAttribution(search = window.location.search): AttributionData {
  const empty: AttributionData = {
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    utm_content: null,
    fbclid: null,
    gclid: null,
    referrer: null,
  };
  try {
    const savedRaw = sessionStorage.getItem(ATTRIBUTION_KEY);
    const current: AttributionData = savedRaw ? { ...empty, ...JSON.parse(savedRaw) } : { ...empty };
    const params = new URLSearchParams(search || "");
    const keys: Array<keyof AttributionData> = [
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_content",
      "fbclid",
      "gclid",
    ];
    let changed = false;
    for (const k of keys) {
      const v = params.get(k);
      if (v && v.trim()) {
        current[k] = v.trim().slice(0, 200);
        changed = true;
      }
    }
    if (!current.referrer && document.referrer) {
      try {
        const refHost = new URL(document.referrer).hostname;
        if (refHost && refHost !== window.location.hostname) {
          current.referrer = document.referrer.slice(0, 500);
          changed = true;
        }
      } catch {
        // ignore invalid referrer
      }
    }
    if (changed || !savedRaw) {
      sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(current));
    }
    return current;
  } catch {
    return empty;
  }
}

export function getAttribution(): AttributionData {
  return captureAttribution(window.location.search);
}

export async function getTrackingConfig(force = false): Promise<PublicTrackingConfig> {
  if (cachedConfig && !force) return cachedConfig;
  if (configPromise && !force) return configPromise;
  configPromise = api<PublicTrackingConfig>("/api/tracking/config")
    .then((cfg) => {
      cachedConfig = cfg;
      return cfg;
    })
    .catch(() => {
      const fallback: PublicTrackingConfig = {
        enabled: false,
        pixel_id: "",
        ga_measurement_id: "",
        gtm_container_id: "",
      };
      cachedConfig = fallback;
      return fallback;
    });
  return configPromise;
}

export function initPixel(pixelId: string) {
  const id = (pixelId || "").trim();
  if (!id || !/^\d{6,24}$/.test(id)) return;
  if (getConsentStatus() !== "granted") return;

  if (!window.fbq) {
    const n = function (...args: unknown[]) {
      if (n.callMethod) {
        (n.callMethod as (...a: unknown[]) => void)(...args);
      } else {
        n.queue!.push(args);
      }
    } as NonNullable<Window["fbq"]>;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    window.fbq = n;
    if (!window._fbq) window._fbq = n;
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(s);
  }

  if (!loadedPixelIds.has(id)) {
    window.fbq("init", id);
    loadedPixelIds.add(id);
  }
}

export function initGA(gaId: string) {
  const id = (gaId || "").trim();
  if (!id || !/^G-[A-Z0-9]{4,20}$/i.test(id)) return;
  if (getConsentStatus() !== "granted") return;
  if (loadedGaIds.has(id)) return;
  loadedGaIds.add(id);

  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = (...args: unknown[]) => {
      window.dataLayer!.push(args);
    };
  }
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(s);
  window.gtag("js", new Date());
  window.gtag("config", id, { send_page_view: false });
}

export function initGTM(gtmId: string) {
  const id = (gtmId || "").trim();
  if (!id || !/^GTM-[A-Z0-9]{4,16}$/i.test(id)) return;
  if (getConsentStatus() !== "granted") return;
  if (loadedGtmIds.has(id)) return;
  loadedGtmIds.add(id);

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(s);
}

const META_EVENT_MAP: Record<TrackableEventName, string> = {
  page_view: "PageView",
  product_view: "ViewContent",
  add_to_cart: "AddToCart",
  initiate_checkout: "InitiateCheckout",
  add_payment_info: "AddPaymentInfo",
  purchase: "Purchase",
};

export interface TrackEventPayload {
  eventId?: string;
  landingPageId?: string | null;
  productId?: string | null;
  value?: number;
  currency?: string;
  contentName?: string;
  contentIds?: string[];
  numItems?: number;
  orderId?: string;
  pixelIdOverride?: string | null;
  skipPixel?: boolean;
  skipServer?: boolean;
}

export function trackEvent(eventName: TrackableEventName, payload: TrackEventPayload = {}): string {
  const eventId = payload.eventId || generateEventId(eventName);
  const attr = getAttribution();
  const consent = getConsentStatus();
  const currency = payload.currency || "BDT";

  // Browser Meta Pixel + GA4 (only when consent granted)
  if (consent === "granted" && !payload.skipPixel) {
    void getTrackingConfig().then((cfg) => {
      if (!cfg.enabled) return;
      const effectivePixel = payload.pixelIdOverride || cfg.pixel_id;
      if (effectivePixel) {
        initPixel(effectivePixel);
        const fbEvent = META_EVENT_MAP[eventName];
        const params: Record<string, unknown> = { currency };
        if (typeof payload.value === "number") params.value = Number(payload.value.toFixed(2));
        if (payload.contentName) params.content_name = payload.contentName;
        const ids = payload.contentIds || (payload.productId ? [payload.productId] : []);
        if (ids.length > 0) {
          params.content_ids = ids;
          params.content_type = "product";
        }
        if (typeof payload.numItems === "number") params.num_items = payload.numItems;
        if (payload.orderId) params.order_id = payload.orderId;
        window.fbq?.("track", fbEvent, params, { eventID: eventId });
      }
      if (cfg.ga_measurement_id) {
        initGA(cfg.ga_measurement_id);
        const gaEventMap: Record<TrackableEventName, string> = {
          page_view: "page_view",
          product_view: "view_item",
          add_to_cart: "add_to_cart",
          initiate_checkout: "begin_checkout",
          add_payment_info: "add_payment_info",
          purchase: "purchase",
        };
        window.gtag?.("event", gaEventMap[eventName], {
          currency,
          value: payload.value,
          transaction_id: payload.orderId,
          page_location: window.location.href,
        });
      }
    });
  }

  // First-party analytics & server-side CAPI forwarding (purchase is recorded directly by POST /api/orders)
  if (!payload.skipServer && eventName !== "purchase") {
    api("/api/tracking/event", {
      method: "POST",
      body: JSON.stringify({
        event_id: eventId,
        event_name: eventName,
        landing_page_id: payload.landingPageId || null,
        product_id: payload.productId || null,
        visitor_id: getVisitorId(),
        session_id: getSessionId(),
        path: window.location.pathname + window.location.search,
        referrer: attr.referrer || document.referrer || null,
        utm_source: attr.utm_source,
        utm_medium: attr.utm_medium,
        utm_campaign: attr.utm_campaign,
        utm_content: attr.utm_content,
        fbclid: attr.fbclid,
        gclid: attr.gclid,
        fbp: consent === "granted" ? getCookie("_fbp") : null,
        fbc: consent === "granted" ? getCookie("_fbc") : null,
        event_source_url: window.location.href.slice(0, 500),
        value: typeof payload.value === "number" ? payload.value : null,
        currency,
        content_name: payload.contentName || null,
        num_items: typeof payload.numItems === "number" ? payload.numItems : null,
      }),
    }).catch(() => {});
  }

  return eventId;
}

export function buildOrderAttribution(options?: { landingPageId?: string | null; eventId?: string }) {
  const attr = getAttribution();
  const consent = getConsentStatus();
  const eventId = options?.eventId || generateEventId("purchase");
  return {
    landing_page_id: options?.landingPageId || null,
    visitor_id: getVisitorId(),
    utm_source: attr.utm_source,
    utm_medium: attr.utm_medium,
    utm_campaign: attr.utm_campaign,
    utm_content: attr.utm_content,
    referrer: attr.referrer,
    fbclid: attr.fbclid,
    gclid: attr.gclid,
    event_id: eventId,
    fbp: consent === "granted" ? getCookie("_fbp") : null,
    fbc: consent === "granted" ? getCookie("_fbc") : null,
    event_source_url: window.location.href.slice(0, 500),
  };
}
