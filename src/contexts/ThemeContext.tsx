import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { api } from "@/lib/api";
import {
  DEFAULT_BRAND_COLOR,
  applyBrandColorToDocument,
  cacheBrandColor,
  getCachedBrandColor,
  normalizeHex,
} from "@/lib/theme";

interface ThemeContextValue {
  brandColor: string;
  setBrandColor: (hex: string, persistCache?: boolean) => void;
  refreshTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  brandColor: DEFAULT_BRAND_COLOR,
  setBrandColor: () => {},
  refreshTheme: async () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [brandColor, setBrandColorState] = useState<string>(() => {
    const initial = getCachedBrandColor();
    if (typeof document !== "undefined") {
      applyBrandColorToDocument(initial);
    }
    return initial;
  });

  const setBrandColor = useCallback((hex: string, persistCache = true) => {
    const normalized = normalizeHex(hex);
    setBrandColorState(normalized);
    applyBrandColorToDocument(normalized);
    if (persistCache) cacheBrandColor(normalized);
  }, []);

  const refreshTheme = useCallback(async () => {
    try {
      const res = await api<Record<string, any>>("/api/settings?keys=theme_settings");
      const serverColor = res?.theme_settings?.brand_color;
      if (typeof serverColor === "string" && /^#[0-9a-fA-F]{3,6}$/.test(serverColor.trim())) {
        setBrandColor(serverColor, true);
      } else {
        setBrandColor(DEFAULT_BRAND_COLOR, true);
      }
    } catch {
      applyBrandColorToDocument(getCachedBrandColor());
    }
  }, [setBrandColor]);

  useEffect(() => {
    applyBrandColorToDocument(brandColor);
  }, []);

  useEffect(() => {
    refreshTheme();
  }, [refreshTheme]);

  return (
    <ThemeContext.Provider value={{ brandColor, setBrandColor, refreshTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
