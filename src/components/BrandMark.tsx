import { DEFAULT_LOGO_URL, useBrand } from "@/contexts/BrandContext";

interface BrandMarkProps {
  size?: "sm" | "md" | "lg";
  layout?: "horizontal" | "stacked";
  showTagline?: boolean;
  tone?: "brand" | "dark";
  className?: string;
}

const BrandMark = ({
  size = "md",
  layout = "horizontal",
  showTagline = true,
  tone = "brand",
  className = "",
}: BrandMarkProps) => {
  const { storeName, tagline, resolvedLogoSrc } = useBrand();

  const imgHeight =
    size === "lg" ? "h-12 sm:h-14" : size === "sm" ? "h-8" : "h-9 sm:h-10";

  const titleSize =
    size === "lg"
      ? "text-2xl sm:text-[1.7rem]"
      : size === "sm"
      ? "text-[1.05rem]"
      : "text-lg sm:text-[1.28rem]";

  const sloganSize =
    size === "lg" ? "text-xs" : size === "sm" ? "text-[9.5px]" : "text-[10px] sm:text-[10.5px]";

  const titleColor = tone === "dark" ? "text-[#1c1917]" : "text-primary";
  const sloganColor = tone === "dark" ? "text-stone-600" : "text-muted-foreground";

  const words = storeName.trim().split(/\s+/);

  return (
    <span
      className={`inline-flex ${
        layout === "stacked" ? "flex-col items-center text-center gap-2" : "items-center gap-2.5"
      } ${className}`}
    >
      <img
        src={resolvedLogoSrc}
        alt={storeName}
        referrerPolicy="no-referrer"
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallbackApplied) {
            img.dataset.fallbackApplied = "1";
            img.src = DEFAULT_LOGO_URL;
          }
        }}
        className={`${imgHeight} w-auto max-w-[140px] object-contain shrink-0 transition-transform duration-200 group-hover:scale-105`}
      />
      <span className={`flex flex-col leading-none ${layout === "stacked" ? "items-center" : "items-start"}`}>
        <span
          className={`font-brand font-extrabold ${titleSize} tracking-[-0.015em] ${titleColor} leading-[1.08] whitespace-nowrap`}
          style={{ fontFamily: '"Outfit", "DM Sans", sans-serif', wordSpacing: "0.08em" }}
        >
          {words.length === 2 ? (
            <>
              <span>{words[0]}</span>{" "}
              <span className="font-bold opacity-90">{words[1]}</span>
            </>
          ) : (
            storeName
          )}
        </span>
        {showTagline && tagline && (
          <span className={`${sloganSize} font-medium tracking-[0.045em] ${sloganColor} mt-0.5 whitespace-nowrap`}>
            {tagline}
          </span>
        )}
      </span>
    </span>
  );
};

export default BrandMark;
