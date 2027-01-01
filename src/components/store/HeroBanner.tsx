import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, ArrowRight, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/contexts/ThemeContext";
import { getBrandPalette } from "@/lib/theme";
import { api } from "@/lib/api";

interface Slider {
  id: string;
  image_url: string;
  link_url: string | null;
}

interface HeroConfig {
  show_text?: boolean;
  badge?: string;
  tags?: string[] | string;
  title?: string;
  subtitle?: string;
  button_text?: string;
  button_link?: string;
}

function parseTags(raw?: string[] | string): string[] {
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim()).filter(Boolean);
  if (typeof raw === "string") return raw.split(",").map((t) => t.trim()).filter(Boolean);
  return [];
}

const DEFAULT_HERO: HeroConfig = {
  show_text: true,
  badge: "Prime Cart Official Delivery",
  tags: ["Fast Delivery", "Original Gadgets", "Live Tracking"],
  title: "Curated gadgets built for everyday clarity",
  subtitle: "Explore smart audio, wearables, chargers, and desk essentials with direct ordering and live delivery tracking.",
  button_text: "Shop Collection",
  button_link: "/shop",
};

const HeroBanner = () => {
  const { brandColor } = useTheme();
  const [sliders, setSliders] = useState<Slider[]>([]);
  const [hero, setHero] = useState<HeroConfig>(DEFAULT_HERO);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    Promise.all([
      api<Slider[]>("/api/sliders").catch(() => []),
      api<Record<string, any>>("/api/settings?keys=hero_settings").catch(() => ({} as Record<string, any>)),
    ]).then(([sl, settings]) => {
      if (Array.isArray(sl) && sl.length > 0) setSliders(sl);
      if (settings?.hero_settings && typeof settings.hero_settings === "object") {
        setHero((prev) => ({
          ...prev,
          show_text: settings.hero_settings.show_text !== false,
          badge: settings.hero_settings.badge ?? prev.badge,
          tags: settings.hero_settings.tags ?? prev.tags,
          title: settings.hero_settings.title || prev.title,
          subtitle: settings.hero_settings.subtitle || prev.subtitle,
          button_text: settings.hero_settings.button_text || prev.button_text,
          button_link: settings.hero_settings.button_link || prev.button_link,
        }));
      }
    });
  }, []);

  useEffect(() => {
    if (sliders.length <= 1 || paused) return;
    const t = setInterval(() => setIdx((p) => (p + 1) % sliders.length), 5500);
    return () => clearInterval(t);
  }, [sliders.length, paused]);

  const palette = getBrandPalette(brandColor);
  const [r, g, b] = palette.rgb;
  const [lr, lg, lb] = palette.lightRgb;
  const tags = parseTags(hero.tags);
  const safeIdx = sliders.length > 0 ? idx % sliders.length : 0;
  const activeSlide = sliders[safeIdx];
  const hasImage = Boolean(activeSlide?.image_url);

  const fallbackBg = `linear-gradient(135deg, ${palette.hex} 0%, ${palette.darkHex} 60%, ${palette.lightHex} 100%)`;

  const textShadowStyle = hasImage
    ? `0 2px 18px rgba(${r},${g},${b},0.68), 0 1px 6px rgba(0,0,0,0.45)`
    : undefined;

  const badgeStyle = {
    backgroundColor: `rgba(${r},${g},${b},0.78)`,
    borderColor: `rgba(${lr},${lg},${lb},0.62)`,
    boxShadow: `0 4px 16px rgba(${r},${g},${b},0.35)`,
    color: palette.fgHex,
  };

  const tagStyle = {
    backgroundColor: `rgba(${r},${g},${b},0.46)`,
    borderColor: `rgba(${lr},${lg},${lb},0.5)`,
    color: "#ffffff",
    textShadow: `0 1px 6px rgba(${r},${g},${b},0.5)`,
  };

  const primaryBtnStyle = {
    backgroundImage: `linear-gradient(135deg, ${palette.hex} 0%, ${palette.lightHex} 100%)`,
    color: palette.fgHex,
    boxShadow: `0 6px 18px rgba(${r},${g},${b},0.38)`,
    borderColor: `rgba(${lr},${lg},${lb},0.45)`,
  };

  const secondaryBtnStyle = {
    backgroundColor: `rgba(${r},${g},${b},0.28)`,
    borderColor: "rgba(255,255,255,0.62)",
    color: "#ffffff",
    boxShadow: `0 2px 12px rgba(${r},${g},${b},0.24)`,
  };

  const showPrev = () => setIdx((p) => (p - 1 + sliders.length) % sliders.length);
  const showNext = () => setIdx((p) => (p + 1) % sliders.length);

  return (
    <section className="container mx-auto px-4 pt-4 sm:pt-5 pb-2">
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="group relative w-full overflow-hidden rounded-2xl border border-border/70 shadow-sm aspect-[16/9] sm:aspect-[16/7] lg:aspect-[21/8] min-h-[220px] max-h-[430px] flex items-center bg-muted"
        style={!hasImage ? { backgroundImage: fallbackBg } : undefined}
      >
        {/* Cross-fading full-cover hero slides */}
        {sliders.map((slide, i) => {
          const isActive = i === safeIdx;
          return (
            <Link
              key={slide.id}
              to={slide.link_url || "/shop"}
              aria-label={hero.title || `Featured slide ${i + 1}`}
              aria-hidden={!isActive}
              tabIndex={isActive ? 0 : -1}
              className={`absolute inset-0 block w-full h-full transition-all duration-700 ease-out motion-reduce:transition-none ${
                isActive ? "opacity-100 scale-100 z-[1]" : "opacity-0 scale-[1.02] z-0 pointer-events-none"
              }`}
            >
              <img
                src={slide.image_url}
                alt={hero.title || "Featured showcase"}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center select-none"
              />
            </Link>
          );
        })}

        {/* Subtle directional scrim only when overlay copy is visible */}
        {hasImage && hero.show_text !== false && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-r from-black/55 via-black/25 to-transparent"
          />
        )}

        {/* Content Overlay */}
        {hero.show_text !== false && (
          <div className="relative z-10 w-full px-6 sm:px-9 lg:px-12 py-6 sm:py-8 lg:py-10 flex items-center pointer-events-none">
            <div className={`w-full pointer-events-auto ${hasImage ? "sm:w-[62%] md:w-[50%] lg:w-[44%] max-w-lg" : "max-w-2xl"} space-y-2.5 sm:space-y-3`}>
              <div className="flex flex-wrap items-center gap-1.5">
                {hero.badge && (
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold tracking-wide border backdrop-blur-md"
                    style={badgeStyle}
                  >
                    <Truck className="h-3 w-3 shrink-0" />
                    {hero.badge}
                  </span>
                )}
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-semibold border backdrop-blur-md"
                    style={tagStyle}
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <h1
                className="font-display font-bold text-xl sm:text-3xl lg:text-[2.2rem] xl:text-[2.45rem] tracking-tight leading-[1.12] text-white"
                style={{ textShadow: textShadowStyle }}
              >
                {hero.title || DEFAULT_HERO.title}
              </h1>

              <p
                className="hidden sm:block text-xs sm:text-sm leading-relaxed text-white/95 font-medium line-clamp-3"
                style={{ textShadow: textShadowStyle }}
              >
                {hero.subtitle || DEFAULT_HERO.subtitle}
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Button
                  asChild
                  size="sm"
                  className="sm:h-10 sm:px-5 px-4 font-semibold border transition-transform duration-150 hover:scale-[1.02] hover:opacity-95"
                  style={primaryBtnStyle}
                >
                  <Link to={activeSlide?.link_url || hero.button_link || "/shop"}>
                    {hero.button_text || "Shop Collection"}
                    <ArrowRight className="h-4 w-4 ml-1.5" />
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="hidden sm:inline-flex sm:h-10 sm:px-5 backdrop-blur-md font-semibold hover:bg-white/20"
                  style={secondaryBtnStyle}
                >
                  <Link to="/track-order">Track Order</Link>
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Modern Carousel Controls */}
        {sliders.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous slide"
              onClick={showPrev}
              className="z-20 absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/85 hover:bg-white border border-black/5 backdrop-blur-md flex items-center justify-center shadow-md transition-all duration-200 hover:scale-105 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
              style={{ color: palette.hex }}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="Next slide"
              onClick={showNext}
              className="z-20 absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/85 hover:bg-white border border-black/5 backdrop-blur-md flex items-center justify-center shadow-md transition-all duration-200 hover:scale-105 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
              style={{ color: palette.hex }}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <div className="z-20 absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/25 backdrop-blur-md border border-white/20">
              {sliders.map((s, i) => {
                const isActive = i === safeIdx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Slide ${i + 1}`}
                    aria-current={isActive ? "true" : undefined}
                    onClick={() => setIdx(i)}
                    className={`h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none ${
                      isActive ? "w-7 bg-white shadow-sm" : "w-1.5 bg-white/55 hover:bg-white/90"
                    }`}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default HeroBanner;
