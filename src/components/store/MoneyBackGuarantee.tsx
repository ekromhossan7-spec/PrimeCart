import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { getBrandPalette } from "@/lib/theme";
import { api } from "@/lib/api";

export interface GuaranteeBannerConfig {
  active?: boolean;
  title?: string;
  description?: string;
}

export const DEFAULT_GUARANTEE_BANNER: Required<GuaranteeBannerConfig> = {
  active: true,
  title: "100% Money Back Guarantee",
  description:
    "If you're not completely satisfied with your purchase, return it within 7 days for a full refund. No questions asked.",
};

const MoneyBackGuarantee = () => {
  const { brandColor } = useTheme();
  const [config, setConfig] = useState<Required<GuaranteeBannerConfig>>(DEFAULT_GUARANTEE_BANNER);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=guarantee_banner_settings")
      .then((res) => {
        const raw = res?.guarantee_banner_settings;
        if (raw && typeof raw === "object") {
          setConfig({
            active: raw.active !== false,
            title: typeof raw.title === "string" && raw.title.trim() ? raw.title : DEFAULT_GUARANTEE_BANNER.title,
            description:
              typeof raw.description === "string" && raw.description.trim()
                ? raw.description
                : DEFAULT_GUARANTEE_BANNER.description,
          });
        }
      })
      .catch(() => {});
  }, []);

  if (!config.active) return null;

  const palette = getBrandPalette(brandColor);

  return (
    <section className="container mx-auto px-4 py-6 sm:py-8">
      <div
        className="w-full rounded-2xl px-6 py-12 sm:px-10 sm:py-16 text-center shadow-sm"
        style={{ backgroundColor: palette.hex }}
      >
        <ShieldCheck
          className="h-11 w-11 sm:h-12 sm:w-12 mx-auto"
          strokeWidth={1.85}
          style={{ color: palette.isDark ? palette.lightHex : palette.fgHex }}
        />
        <h2
          className="font-display font-bold text-2xl sm:text-3xl tracking-tight mt-4"
          style={{ color: palette.fgHex }}
        >
          {config.title}
        </h2>
        <p
          className="text-sm sm:text-[15px] leading-relaxed max-w-lg mx-auto mt-3"
          style={{ color: palette.isDark ? "rgba(255,255,255,0.78)" : "rgba(28,25,23,0.78)" }}
        >
          {config.description}
        </p>
      </div>
    </section>
  );
};

export default MoneyBackGuarantee;
