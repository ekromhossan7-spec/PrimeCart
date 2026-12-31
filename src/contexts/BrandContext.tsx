import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";

export const DEFAULT_STORE_NAME = "Prime Cart";
export const DEFAULT_TAGLINE = "Shop Smart. Live Better.";
export const DEFAULT_LOGO_URL = "/assets/aistudio/44b5780a-d7db-4108-832b-113f38a93d34_3c140f67.png";

const BRAND_CACHE_KEY = "prime_cart_brand_config_v1";

export interface BrandConfig {
  storeName: string;
  tagline: string;
  logoUrl: string;
  logoVersion: number;
}

interface BrandContextValue extends BrandConfig {
  resolvedLogoSrc: string;
  setBrandConfig: (partial: Partial<Pick<BrandConfig, "storeName" | "tagline" | "logoUrl">>, bumpVersion?: boolean) => void;
  refreshBrand: () => Promise<void>;
}

const DEFAULT_CONFIG: BrandConfig = {
  storeName: DEFAULT_STORE_NAME,
  tagline: DEFAULT_TAGLINE,
  logoUrl: DEFAULT_LOGO_URL,
  logoVersion: 0,
};

export function appendLogoVersion(url: string, version: number): string {
  const clean = String(url || "").trim() || DEFAULT_LOGO_URL;
  if (!version || clean.startsWith("data:") || clean.startsWith("blob:")) return clean;
  const sep = clean.includes("?") ? "&" : "?";
  return `${clean}${sep}v=${version}`;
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
  const logoSrc = appendLogoVersion(cfg.logoUrl, cfg.logoVersion);
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon && logoSrc) {
    icon.href = logoSrc;
  }
}

const BrandContext = createContext<BrandContextValue>({
  ...DEFAULT_CONFIG,
  resolvedLogoSrc: DEFAULT_LOGO_URL,
  setBrandConfig: () => {},
  refreshBrand: async () => {},
});

export function BrandProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<BrandConfig>(() => readCache());

  const setBrandConfig = useCallback(
    (partial: Partial<Pick<BrandConfig, "storeName" | "tagline" | "logoUrl">>, bumpVersion = true) => {
      setConfig((prev) => {
        const next: BrandConfig = {
          storeName: partial.storeName !== undefined ? (partial.storeName.trim() || DEFAULT_STORE_NAME) : prev.storeName,
          tagline: partial.tagline !== undefined ? partial.tagline.trim() : prev.tagline,
          logoUrl: partial.logoUrl !== undefined ? (partial.logoUrl.trim() || DEFAULT_LOGO_URL) : prev.logoUrl,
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
        const nextName = String(hs.store_name || "").trim() || DEFAULT_STORE_NAME;
        const nextTagline =
          hs.tagline !== undefined && hs.tagline !== null && String(hs.tagline).trim() !== ""
            ? String(hs.tagline).trim()
            : DEFAULT_TAGLINE;
        const serverVer = Number(hs.updated_at_ts || 0);
        setConfig((prev) => {
          const logoChanged = nextLogo !== prev.logoUrl;
          const next: BrandConfig = {
            storeName: nextName,
            tagline: nextTagline,
            logoUrl: nextLogo,
            logoVersion: serverVer || (logoChanged ? Date.now() : prev.logoVersion),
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

  // Keep multiple open tabs synced when logo or name changes
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === BRAND_CACHE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          const next: BrandConfig = {
            storeName: String(parsed?.storeName || DEFAULT_STORE_NAME),
            tagline: String(parsed?.tagline ?? DEFAULT_TAGLINE),
            logoUrl: String(parsed?.logoUrl || DEFAULT_LOGO_URL),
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

  return (
    <BrandContext.Provider value={{ ...config, resolvedLogoSrc, setBrandConfig, refreshBrand }}>
      {children}
    </BrandContext.Provider>
  );
}

export function useBrand() {
  return useContext(BrandContext);
}
