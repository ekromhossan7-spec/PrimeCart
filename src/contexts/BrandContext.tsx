import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";

export const DEFAULT_STORE_NAME = "Prime Cart";
export const DEFAULT_TAGLINE = "Shop Smart. Live Better.";
export const DEFAULT_LOGO_URL = "/assets/aistudio/44b5780a-d7db-4108-832b-113f38a93d34_3c140f67.png";
export const DEFAULT_FAVICON_URL = "/favicon.svg";

const BRAND_CACHE_KEY = "prime_cart_brand_config_v1";

export interface BrandConfig {
  storeName: string;
  tagline: string;
  logoUrl: string;
  faviconUrl: string;
  logoVersion: number;
}

interface BrandContextValue extends BrandConfig {
  resolvedLogoSrc: string;
  resolvedFaviconSrc: string;
  setBrandConfig: (
    partial: Partial<Pick<BrandConfig, "storeName" | "tagline" | "logoUrl" | "faviconUrl">>,
    bumpVersion?: boolean
  ) => void;
  refreshBrand: () => Promise<void>;
}

const DEFAULT_CONFIG: BrandConfig = {
  storeName: DEFAULT_STORE_NAME,
  tagline: DEFAULT_TAGLINE,
  logoUrl: DEFAULT_LOGO_URL,
  faviconUrl: DEFAULT_FAVICON_URL,
  logoVersion: 0,
};

export function appendLogoVersion(url: string, version: number): string {
  const clean = String(url || "").trim() || DEFAULT_LOGO_URL;
  if (!version || clean.startsWith("data:") || clean.startsWith("blob:")) return clean;
  const sep = clean.includes("?") ? "&" : "?";
  return `${clean}${sep}v=${version}`;
}

export function resolveFaviconSrc(faviconUrl: string, version: number): string {
  const clean = String(faviconUrl || "").trim() || DEFAULT_FAVICON_URL;
  if (!version || clean.startsWith("data:") || clean.startsWith("blob:")) return clean;
  const sep = clean.includes("?") ? "&" : "?";
  return `${clean}${sep}v=${version}`;
}

function detectFaviconMime(url: string): string {
  const lower = url.toLowerCase();
  if (lower.startsWith("data:image/svg+xml") || lower.includes(".svg")) return "image/svg+xml";
  if (lower.startsWith("data:image/x-icon") || lower.startsWith("data:image/vnd.microsoft.icon") || lower.includes(".ico")) {
    return "image/x-icon";
  }
  if (lower.startsWith("data:image/webp") || lower.includes(".webp")) return "image/webp";
  if (lower.startsWith("data:image/jpeg") || lower.includes(".jpg") || lower.includes(".jpeg")) return "image/jpeg";
  return "image/png";
}

function readCache(): BrandConfig {
  try {
    const raw = localStorage.getItem(BRAND_CACHE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      storeName: String(parsed?.storeName || DEFAULT_STORE_NAME),
      tagline: String(parsed?.tagline ?? DEFAULT_TAGLINE),
      logoUrl: String(parsed?.logoUrl || DEFAULT_LOGO_URL),
      faviconUrl: String(parsed?.faviconUrl || DEFAULT_FAVICON_URL),
      logoVersion: Number(parsed?.logoVersion || 0),
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function writeCache(cfg: BrandConfig) {
  try {
    localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

function syncDocumentBrand(cfg: BrandConfig) {
  if (typeof document === "undefined") return;
  const faviconSrc = resolveFaviconSrc(cfg.faviconUrl, cfg.logoVersion);
  const mime = detectFaviconMime(faviconSrc);
  let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!icon) {
    icon = document.createElement("link");
    icon.rel = "icon";
    document.head.appendChild(icon);
  }
  icon.type = mime;
  icon.href = faviconSrc;
  let shortcut = document.querySelector<HTMLLinkElement>('link[rel="shortcut icon"]');
  if (!shortcut) {
    shortcut = document.createElement("link");
    shortcut.rel = "shortcut icon";
    document.head.appendChild(shortcut);
  }
  shortcut.type = mime;
  shortcut.href = faviconSrc;
}

const BrandContext = createContext<BrandContextValue>({
  ...DEFAULT_CONFIG,
  resolvedLogoSrc: DEFAULT_LOGO_URL,
  resolvedFaviconSrc: DEFAULT_FAVICON_URL,
  setBrandConfig: () => {},
  refreshBrand: async () => {},
});

export function BrandProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<BrandConfig>(() => readCache());

  const setBrandConfig = useCallback(
    (
      partial: Partial<Pick<BrandConfig, "storeName" | "tagline" | "logoUrl" | "faviconUrl">>,
      bumpVersion = true
    ) => {
      setConfig((prev) => {
        const next: BrandConfig = {
          storeName:
            partial.storeName !== undefined ? partial.storeName.trim() || DEFAULT_STORE_NAME : prev.storeName,
          tagline: partial.tagline !== undefined ? partial.tagline.trim() : prev.tagline,
          logoUrl: partial.logoUrl !== undefined ? partial.logoUrl.trim() || DEFAULT_LOGO_URL : prev.logoUrl,
          faviconUrl:
            partial.faviconUrl !== undefined
              ? partial.faviconUrl.trim() || DEFAULT_FAVICON_URL
              : prev.faviconUrl,
          logoVersion: bumpVersion ? Date.now() : prev.logoVersion,
        };
        writeCache(next);
        syncDocumentBrand(next);
        return next;
      });
    },
    []
  );

  const refreshBrand = useCallback(async () => {
    try {
      const res = await api<Record<string, any>>("/api/settings?keys=header_settings");
      const hs = res?.header_settings;
      if (hs && typeof hs === "object") {
        const nextLogo = String(hs.logo_url || "").trim() || DEFAULT_LOGO_URL;
        const nextFavicon = String(hs.favicon_url || "").trim() || DEFAULT_FAVICON_URL;
        const nextName = String(hs.store_name || "").trim() || DEFAULT_STORE_NAME;
        const nextTagline =
          hs.tagline !== undefined && hs.tagline !== null && String(hs.tagline).trim() !== ""
            ? String(hs.tagline).trim()
            : DEFAULT_TAGLINE;
        const serverVer = Number(hs.updated_at_ts || 0);
        setConfig((prev) => {
          const changed = nextLogo !== prev.logoUrl || nextFavicon !== prev.faviconUrl;
          const next: BrandConfig = {
            storeName: nextName,
            tagline: nextTagline,
            logoUrl: nextLogo,
            faviconUrl: nextFavicon,
            logoVersion: serverVer || (changed ? Date.now() : prev.logoVersion),
          };
          writeCache(next);
          syncDocumentBrand(next);
          return next;
        });
      }
    } catch {
      // keep cached/default branding
    }
  }, []);

  useEffect(() => {
    syncDocumentBrand(config);
    refreshBrand();
  }, [refreshBrand]);

  // Keep multiple open tabs synced when logo, favicon, or name changes
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === BRAND_CACHE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          const next: BrandConfig = {
            storeName: String(parsed?.storeName || DEFAULT_STORE_NAME),
            tagline: String(parsed?.tagline ?? DEFAULT_TAGLINE),
            logoUrl: String(parsed?.logoUrl || DEFAULT_LOGO_URL),
            faviconUrl: String(parsed?.faviconUrl || DEFAULT_FAVICON_URL),
            logoVersion: Number(parsed?.logoVersion || 0),
          };
          setConfig(next);
          syncDocumentBrand(next);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const resolvedLogoSrc = appendLogoVersion(config.logoUrl, config.logoVersion);
  const resolvedFaviconSrc = resolveFaviconSrc(config.faviconUrl, config.logoVersion);

  return (
    <BrandContext.Provider
      value={{ ...config, resolvedLogoSrc, resolvedFaviconSrc, setBrandConfig, refreshBrand }}
    >
      {children}
    </BrandContext.Provider>
  );
}

export function useBrand() {
  return useContext(BrandContext);
}
