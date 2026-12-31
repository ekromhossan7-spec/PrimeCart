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
    if (sliders.length <= 1) return;
    const t = setInterval(() => setIdx((p) => (p + 1) % sliders.length), 5000);
    return () => clearInterval(t);
  }, [sliders.length]);

  const palette = getBrandPalette(brandColor);
  const [r, g, b] = palette.rgb;
  const [lr, lg, lb] = palette.lightRgb;
  const tags = parseTags(hero.tags);
  const activeSlide = sliders[idx];
  const hasImage = Boolean(activeSlide?.image_url);

  const fallbackBg = `linear-gradient(135deg, ${palette.hex} 0%, ${palette.darkHex} 60%, ${palette.lightHex} 100%)`;

  const textShadowStyle = hasImage
    ? `0 2px 18px rgba(${r},${g},${b},0.72), 0 1px 6px rgba(0,0,0,0.45)`
    : undefined;

  const badgeStyle = {
    backgroundColor: `rgba(${r},${g},${b},0.76)`,
    borderColor: `rgba(${lr},${lg},${lb},0.65)`,
    boxShadow: `0 4px 16px rgba(${r},${g},${b},0.38)`,
    color: palette.fgHex,
  };

  const tagStyle = {
    backgroundColor: `rgba(${r},${g},${b},0.44)`,
    borderColor: `rgba(${lr},${lg},${lb},0.55)`,
    color: "#ffffff",
    textShadow: `0 1px 6px rgba(${r},${g},${b},0.55)`,
  };

  const primaryBtnStyle = {
    backgroundImage: `linear-gradient(135deg, ${palette.hex} 0%, ${palette.lightHex} 100%)`,
    color: palette.fgHex,
    boxShadow: `0 6px 20px rgba(${r},${g},${b},0.42)`,
    borderColor: `rgba(${lr},${lg},${lb},0.5)`,
  };

  const secondaryBtnStyle = {
    backgroundColor: `rgba(${r},${g},${b},0.26)`,
    borderColor: `rgba(255,255,255,0.58)`,
    color: "#ffffff",
    boxShadow: `0 2px 12px rgba(${r},${g},${b},0.24)`,
  };

  return (
    <section
      className="relative w-full overflow-hidden min-h-[430px] sm:min-h-[460px] lg:min-h-[500px] xl:min-h-[540px] flex items-center"
      style={!hasImage ? { backgroundImage: fallbackBg } : undefined}
    >
      {/* Full-bleed 100% Hero Background Image */}
      {hasImage && (
        <Link
          to={activeSlide.link_url || "/shop"}
          className="absolute inset-0 z-0 block w-full h-full"
          aria-label={hero.title || "Featured hero"}
        >
          <img
            src={activeSlide.image_url}
            alt={hero.title || "Featured showcase"}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center transition-opacity duration-500"
          />
        </Link>
      )}

      {/* Content Container: keeps 30% text zone on the left & 60%+ clear image on the right */}
      {hero.show_text !== false && (
        <div className="relative z-10 w-full max-w-[1600px] mx-auto px-6 sm:px-8 lg:px-10 py-14 lg:py-16 flex items-center">
          <div className={`w-full ${hasImage ? "lg:w-[32%] lg:min-w-[320px] max-w-md" : "max-w-3xl"} space-y-4`}>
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
                  className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-semibold border backdrop-blur-md"
                  style={tagStyle}
                >
                  {tag}
                </span>
              ))}
            </div>

            <h1
              className="font-display font-bold text-3xl sm:text-4xl lg:text-[2.15rem] xl:text-[2.5rem] tracking-tight leading-[1.12] text-white"
              style={{ textShadow: textShadowStyle }}
            >
              {hero.title || DEFAULT_HERO.title}
            </h1>

            <p
              className="text-sm leading-relaxed text-white/95 font-medium"
              style={{ textShadow: textShadowStyle }}
            >
              {hero.subtitle || DEFAULT_HERO.subtitle}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Button
                asChild
                size="default"
                className="px-5 font-semibold border transition-transform duration-150 hover:scale-[1.02] hover:opacity-95"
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
                size="default"
                className="px-5 backdrop-blur-md font-semibold hover:bg-white/20"
                style={secondaryBtnStyle}
              >
                <Link to="/track-order">Track Order</Link>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Carousel Controls */}
      {sliders.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous slide"
            onClick={() => setIdx((p) => (p - 1 + sliders.length) % sliders.length)}
            className="z-20 absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/85 backdrop-blur flex items-center justify-center text-foreground hover:bg-white shadow-sm transition-colors"
            style={{ color: palette.hex }}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Next slide"
            onClick={() => setIdx((p) => (p + 1) % sliders.length)}
            className="z-20 absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/85 backdrop-blur flex items-center justify-center text-foreground hover:bg-white shadow-sm transition-colors"
            style={{ color: palette.hex }}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <div className="z-20 absolute bottom-4 right-5 flex items-center gap-1.5">
            {sliders.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Slide ${i + 1}`}
                onClick={() => setIdx(i)}
                className={`h-2 rounded-full transition-all border border-white/70 ${i === idx ? "w-6 shadow-md" : "w-2 bg-white/55 hover:bg-white/85"}`}
                style={i === idx ? { backgroundColor: palette.hex } : undefined}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
};

export default HeroBanner;
