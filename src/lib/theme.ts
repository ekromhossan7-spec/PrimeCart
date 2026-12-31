export const DEFAULT_BRAND_COLOR = "#700151";
export const BRAND_COLOR_STORAGE_KEY = "prime_cart_brand_color";

export function normalizeHex(color?: string | null): string {
  const c = String(color || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(c)) {
    return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`.toLowerCase();
  }
  return DEFAULT_BRAND_COLOR;
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = normalizeHex(hex).slice(1);
  return [
    parseInt(n.slice(0, 2), 16),
    parseInt(n.slice(2, 4), 16),
    parseInt(n.slice(4, 6), 16),
  ];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[r, g, b].map((v) => clamp(v).toString(16).padStart(2, "0")).join("")}`;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60;
        break;
      case gn:
        h = ((bn - rn) / delta + 2) * 60;
        break;
      default:
        h = ((rn - gn) / delta + 4) * 60;
        break;
    }
  }

  return [
    Math.round(h * 10) / 10,
    Math.round(s * 1000) / 10,
    Math.round(l * 1000) / 10,
  ];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (h >= 0 && h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

export function shiftLightness(hex: string, delta: number): string {
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const nextL = Math.max(6, Math.min(92, l + delta));
  const [nr, ng, nb] = hslToRgb(h, s, nextL);
  return rgbToHex(nr, ng, nb);
}

export function isLightColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

export function getBrandPalette(rawHex?: string | null) {
  const hex = normalizeHex(rawHex);
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const darkHex = shiftLightness(hex, -6);
  const lightHex = shiftLightness(hex, 16);
  const [dr, dg, db] = hexToRgb(darkHex);
  const [dh, ds, dl] = rgbToHsl(dr, dg, db);
  const lightText = !isLightColor(hex);
  const fgHex = lightText ? "#ffffff" : "#1c1917";
  const fgHsl = lightText ? "0 0% 100%" : "20 14% 12%";
  const softSecSat = Math.min(58, Math.max(18, Math.round(s * 0.6)));
  const secFgLight = Math.max(16, Math.min(34, Math.round(l)));

  return {
    hex,
    rgb: [r, g, b] as [number, number, number],
    rgbString: `${r}, ${g}, ${b}`,
    hslString: `${h} ${s}% ${l}%`,
    darkHex,
    darkHslString: `${dh} ${ds}% ${dl}%`,
    lightHex,
    lightRgb: hexToRgb(lightHex),
    fgHex,
    fgHsl,
    isDark: lightText,
    secondaryHsl: `${h} ${softSecSat}% 95.5%`,
    secondaryFgHsl: `${h} ${Math.min(s, 96)}% ${secFgLight}%`,
    pageGradient: `linear-gradient(135deg, rgba(${r}, ${g}, ${b}, 0.08) 0%, rgba(255, 255, 255, 0.98) 34%, rgba(${r}, ${g}, ${b}, 0.03) 68%, rgba(${r}, ${g}, ${b}, 0.085) 100%)`,
    borderTint: `${h} 18% 89%`,
    mutedTint: `${h} 22% 95.5%`,
    sidebarBg: `${h} 36% 9%`,
    sidebarAccent: `${h} 34% 15%`,
    sidebarBorder: `${h} 26% 18%`,
  };
}

export function applyBrandColorToDocument(rawHex?: string | null): string {
  const palette = getBrandPalette(rawHex);
  const root = document.documentElement;

  root.style.setProperty("--brand-color", palette.hex);
  root.style.setProperty("--brand-rgb", palette.rgbString);
  root.style.setProperty("--brand-dark", palette.darkHex);
  root.style.setProperty("--brand-light", palette.lightHex);
  root.style.setProperty("--brand-foreground", palette.fgHex);
  root.style.setProperty("--page-gradient", palette.pageGradient);

  root.style.setProperty("--primary", palette.hslString);
  root.style.setProperty("--primary-foreground", palette.fgHsl);
  root.style.setProperty("--accent", palette.darkHslString);
  root.style.setProperty("--accent-foreground", palette.fgHsl);
  root.style.setProperty("--ring", palette.hslString);
  root.style.setProperty("--secondary", palette.secondaryHsl);
  root.style.setProperty("--secondary-foreground", palette.secondaryFgHsl);
  root.style.setProperty("--border", palette.borderTint);
  root.style.setProperty("--input", palette.borderTint);
  root.style.setProperty("--muted", palette.mutedTint);

  root.style.setProperty("--sidebar-background", palette.sidebarBg);
  root.style.setProperty("--sidebar-accent", palette.sidebarAccent);
  root.style.setProperty("--sidebar-border", palette.sidebarBorder);
  root.style.setProperty("--sidebar-primary", palette.hslString);
  root.style.setProperty("--sidebar-primary-foreground", palette.fgHsl);
  root.style.setProperty("--sidebar-ring", palette.hslString);

  return palette.hex;
}

export function getCachedBrandColor(): string {
  try {
    const stored = localStorage.getItem(BRAND_COLOR_STORAGE_KEY);
    if (stored && /^#[0-9a-fA-F]{6}$/.test(stored)) {
      return stored.toLowerCase();
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_BRAND_COLOR;
}

export function cacheBrandColor(hex: string) {
  try {
    localStorage.setItem(BRAND_COLOR_STORAGE_KEY, normalizeHex(hex));
  } catch {
    // ignore storage errors
  }
}
