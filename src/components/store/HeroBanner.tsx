import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, ArrowRight, Truck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/contexts/ThemeContext";
import { getBrandPalette } from "@/lib/theme";
import { api } from "@/lib/api";

interface Slider {
  id: string;
  image_url: string;
  link_url: string | null;
}

export interface HeroConfig {
  enabled?: boolean;
  autoplay?: boolean;
  autoplay_interval_ms?: number;
  show_arrows?: boolean;
  show_indicators?: boolean;
  right_mode?: "text" | "image";
  right_image_url?: string;
  right_image_link?: string;
  right_image_alt?: string;
  show_text?: boolean;
  show_badge?: boolean;
  show_tags?: boolean;
  show_subtitle?: boolean;
  show_button?: boolean;
  show_secondary_button?: boolean;
  badge?: string;
  tags?: string[] | string;
  title?: string;
  subtitle?: string;
  button_text?: string;
  button_link?: string;
  secondary_button_text?: string;
  secondary_button_link?: string;
}

function parseTags(raw?: string[] | string): string[] {
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim()).filter(Boolean);
  if (typeof raw === "string") return raw.split(",").map((t) => t.trim()).filter(Boolean);
  return [];
}

export const DEFAULT_HERO_CONFIG: HeroConfig = {
  enabled: true,
  autoplay: true,
  autoplay_interval_ms: 5000,
  show_arrows: true,
  show_indicators: true,
  right_mode: "text",
  right_image_url: "",
  right_image_link: "/shop",
  right_image_alt: "Featured promotion",
  show_text: true,
  show_badge: true,
  show_tags: true,
  show_subtitle: true,
  show_button: true,
  show_secondary_button: true,
  badge: "Prime Cart Official Delivery",
  tags: ["Fast Delivery", "Original Gadgets", "Live Tracking"],
  title: "Curated gadgets built for everyday clarity",
  subtitle:
    "Explore smart audio, wearables, chargers, and desk essentials with direct ordering and live delivery tracking.",
  button_text: "Shop Collection",
  button_link: "/shop",
  secondary_button_text: "Track Order",
  secondary_button_link: "/track-order",
};

const HeroBanner = () => {
  const { brandColor } = useTheme();
  const [sliders, setSliders] = useState<Slider[]>([]);
  const [hero, setHero] = useState<HeroConfig>(DEFAULT_HERO_CONFIG);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    Promise.all([
      api<Slider[]>("/api/sliders").catch(() => []),
      api<Record<string, any>>("/api/settings?keys=hero_settings").catch(() => ({} as Record<string, any>)),
    ]).then(([sl, settings]) => {
      if (Array.isArray(sl)) setSliders(sl.filter((s) => Boolean(s?.image_url)));
      if (settings?.hero_settings && typeof settings.hero_settings === "object") {
        const hs = settings.hero_settings;
        setHero((prev) => ({
          ...prev,
          enabled: hs.enabled !== false,
          autoplay: hs.autoplay !== false,
          autoplay_interval_ms:
            Number.isFinite(Number(hs.autoplay_interval_ms)) && Number(hs.autoplay_interval_ms) >= 2000
              ? Number(hs.autoplay_interval_ms)
              : prev.autoplay_interval_ms,
          show_arrows: hs.show_arrows !== false,
          show_indicators: hs.show_indicators !== false,
          right_mode: hs.right_mode === "image" ? "image" : "text",
          right_image_url: typeof hs.right_image_url === "string" ? hs.right_image_url : "",
          right_image_link: typeof hs.right_image_link === "string" && hs.right_image_link.trim() ? hs.right_image_link : "/shop",
          right_image_alt: typeof hs.right_image_alt === "string" ? hs.right_image_alt : "Featured promotion",
          show_text: hs.show_text !== false,
          show_badge: hs.show_badge !== false,
          show_tags: hs.show_tags !== false,
          show_subtitle: hs.show_subtitle !== false,
          show_button: hs.show_button !== false,
          show_secondary_button: hs.show_secondary_button !== false,
          badge: hs.badge ?? prev.badge,
          tags: hs.tags ?? prev.tags,
          title: hs.title || prev.title,
          subtitle: hs.subtitle || prev.subtitle,
          button_text: hs.button_text || prev.button_text,
          button_link: hs.button_link || prev.button_link,
          secondary_button_text: hs.secondary_button_text || prev.secondary_button_text,
          secondary_button_link: hs.secondary_button_link || prev.secondary_button_link,
        }));
      }
    });
  }, []);

  useEffect(() => {
    if (hero.autoplay === false || sliders.length <= 1 || paused) return;
    const delay = Math.max(2000, Number(hero.autoplay_interval_ms) || 5000);
    const t = setInterval(() => setIdx((p) => (p + 1) % sliders.length), delay);
    return () => clearInterval(t);
  }, [hero.autoplay, hero.autoplay_interval_ms, sliders.length, paused]);

  if (hero.enabled === false) return null;

  const palette = getBrandPalette(brandColor);
  const [r, g, b] = palette.rgb;
  const [lr, lg, lb] = palette.lightRgb;
  const tags = parseTags(hero.tags);
  const safeIdx = sliders.length > 0 ? idx % sliders.length : 0;
  const hasSlides = sliders.length > 0;
  const rightMode = hero.right_mode === "image" ? "image" : "text";
  const hasRightImage = Boolean(hero.right_image_url?.trim());

  const brandPanelBg = `linear-gradient(145deg, ${palette.hex} 0%, ${palette.darkHex} 58%, ${palette.lightHex} 100%)`;

  const showPrev = () => setIdx((p) => (p - 1 + sliders.length) % sliders.length);
  const showNext = () => setIdx((p) => (p + 1) % sliders.length);

  return (
    <section className="container mx-auto px-4 pt-4 sm:pt-5 pb-2">
      <div className="grid grid-cols-1 lg:grid-cols-[7fr_3fr] gap-3 sm:gap-4 items-stretch">
        {/* LEFT 70% — Multi-Image Carousel */}
        <div
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          className="group relative w-full overflow-hidden rounded-2xl border border-border/70 shadow-sm aspect-[16/9] sm:aspect-[16/8] lg:aspect-auto lg:h-[360px] xl:h-[400px] bg-muted/60"
          style={!hasSlides ? { backgroundImage: brandPanelBg } : undefined}
        >
          {hasSlides ? (
            sliders.map((slide, i) => {
              const isActive = i === safeIdx;
              return (
                <Link
                  key={slide.id}
                  to={slide.link_url || "/shop"}
                  aria-label={hero.title || `Hero banner ${i + 1}`}
                  aria-hidden={!isActive}
                  tabIndex={isActive ? 0 : -1}
                  className={`absolute inset-0 block w-full h-full overflow-hidden transition-opacity duration-700 ease-out motion-reduce:transition-none ${
                    isActive ? "opacity-100 z-[1]" : "opacity-0 z-0 pointer-events-none"
                  }`}
                >
                  {/* Soft ambient backdrop prevents empty bars without cropping mismatched aspect ratios */}
                  <img
                    src={slide.image_url}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover object-center scale-110 blur-xl opacity-35 select-none pointer-events-none"
                  />
                  {/* Full uncropped foreground image */}
                  <img
                    src={slide.image_url}
                    alt={hero.title || `Featured slide ${i + 1}`}
                    referrerPolicy="no-referrer"
                    className="relative z-[1] w-full h-full object-contain object-center select-none"
                  />
                </Link>
              );
            })
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8 text-white">
              <Sparkles className="h-10 w-10 mb-3 opacity-85" />
              <p className="font-display font-bold text-xl sm:text-2xl">
                {hero.title || DEFAULT_HERO_CONFIG.title}
              </p>
              <p className="text-sm text-white/80 mt-2 max-w-md">
                Upload hero banner slides in Admin Panel → Pages Management.
              </p>
            </div>
          )}

          {/* Manual Arrow Controls */}
          {hasSlides && sliders.length > 1 && hero.show_arrows !== false && (
            <>
              <button
                type="button"
                aria-label="Previous slide"
                onClick={showPrev}
                className="z-20 absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/88 hover:bg-white border border-black/5 backdrop-blur-md flex items-center justify-center shadow-md transition-all duration-200 hover:scale-105 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                style={{ color: palette.hex }}
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                onClick={showNext}
                className="z-20 absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/88 hover:bg-white border border-black/5 backdrop-blur-md flex items-center justify-center shadow-md transition-all duration-200 hover:scale-105 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                style={{ color: palette.hex }}
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          {/* Indicator Dots matching reference screenshot: round muted dots + brand-colored active pill */}
          {hasSlides && sliders.length > 1 && hero.show_indicators !== false && (
            <div className="z-20 absolute bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-2 px-2 py-1">
              {sliders.map((s, i) => {
                const isActive = i === safeIdx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Slide ${i + 1}`}
                    aria-current={isActive ? "true" : undefined}
                    onClick={() => setIdx(i)}
                    className={`h-2.5 rounded-full transition-all duration-300 motion-reduce:transition-none shadow-sm ${
                      isActive ? "w-7" : "w-2.5 bg-white/75 hover:bg-white"
                    }`}
                    style={isActive ? { backgroundColor: palette.hex } : undefined}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT 30% — Dynamic Content Area (Mode A: Text Content OR Mode B: Fixed Image) */}
        {rightMode === "image" ? (
          <div className="relative w-full overflow-hidden rounded-2xl border border-border/70 shadow-sm aspect-[16/9] sm:aspect-[16/7] lg:aspect-auto lg:h-[360px] xl:h-[400px] bg-muted/60">
            {hasRightImage ? (
              <Link
                to={hero.right_image_link || "/shop"}
                className="group relative block w-full h-full overflow-hidden"
                aria-label={hero.right_image_alt || "Featured promotion"}
              >
                <img
                  src={hero.right_image_url}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover object-center scale-110 blur-xl opacity-35 select-none pointer-events-none"
                />
                <img
                  src={hero.right_image_url}
                  alt={hero.right_image_alt || "Featured promotion"}
                  referrerPolicy="no-referrer"
                  className="relative z-[1] w-full h-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.02] select-none"
                />
              </Link>
            ) : (
              <div
                className="w-full h-full flex flex-col items-center justify-center text-center p-6 text-white"
                style={{ backgroundImage: brandPanelBg }}
              >
                <p className="font-display font-bold text-lg">Promotional Banner</p>
                <p className="text-xs text-white/80 mt-1.5 max-w-[220px]">
                  Upload a fixed promotional image in Admin Panel → Hero Section settings.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div
            className="relative w-full rounded-2xl border border-border/50 shadow-sm overflow-hidden flex flex-col justify-center p-6 sm:p-7 lg:h-[360px] xl:h-[400px]"
            style={{ backgroundImage: brandPanelBg, color: palette.fgHex }}
          >
            {/* Subtle decorative accent ring */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-12 -right-12 h-40 w-40 rounded-full opacity-20"
              style={{ backgroundColor: palette.lightHex }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-14 -left-10 h-36 w-36 rounded-full opacity-15"
              style={{ backgroundColor: "#ffffff" }}
            />

            {hero.show_text !== false && (
              <div className="relative z-10 flex flex-col gap-3">
                {hero.show_badge !== false && hero.badge && (
                  <span
                    className="self-start inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold tracking-wide border backdrop-blur-md"
                    style={{
                      backgroundColor: `rgba(${r},${g},${b},0.45)`,
                      borderColor: `rgba(${lr},${lg},${lb},0.55)`,
                      color: palette.fgHex,
                    }}
                  >
                    <Truck className="h-3 w-3 shrink-0" />
                    {hero.badge}
                  </span>
                )}

                <h1 className="font-display font-bold text-2xl sm:text-[1.65rem] xl:text-[1.85rem] leading-[1.15] tracking-tight text-white">
                  {hero.title || DEFAULT_HERO_CONFIG.title}
                </h1>

                {hero.show_subtitle !== false && (
                  <p className="text-xs sm:text-[13.5px] leading-relaxed text-white/88 line-clamp-3">
                    {hero.subtitle || DEFAULT_HERO_CONFIG.subtitle}
                  </p>
                )}

                {hero.show_tags !== false && tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[10.5px] font-medium bg-white/14 border border-white/25 text-white"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {(hero.show_button !== false || hero.show_secondary_button !== false) && (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    {hero.show_button !== false && (
                      <Button
                        asChild
                        size="sm"
                        className="bg-white hover:bg-white/95 font-semibold px-4 shadow-sm"
                        style={{ color: palette.hex }}
                      >
                        <Link to={hero.button_link || "/shop"}>
                          {hero.button_text || "Shop Collection"}
                          <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                        </Link>
                      </Button>
                    )}
                    {hero.show_secondary_button !== false && (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="border-white/50 bg-transparent text-white hover:bg-white/15 hover:text-white font-medium px-3.5"
                      >
                        <Link to={hero.secondary_button_link || "/track-order"}>
                          {hero.secondary_button_text || "Track Order"}
                        </Link>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export default HeroBanner;
