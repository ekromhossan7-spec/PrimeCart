import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { api } from "@/lib/api";

interface PromoBanner {
  title: string;
  subtitle?: string;
  label?: string;
  linkText?: string;
  linkUrl?: string;
  imageUrl?: string;
  variant?: "primary" | "dark";
}

const PromoBanners = () => {
  const [banners, setBanners] = useState<PromoBanner[]>([]);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=promo_banners")
      .then((res) => {
        if (Array.isArray(res.promo_banners) && res.promo_banners.length > 0) {
          setBanners(res.promo_banners);
        }
      })
      .catch(() => {});
  }, []);

  if (banners.length === 0) return null;

  return (
    <section className="container mx-auto px-4 py-6 sm:py-8">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {banners.map((b, i) => (
          <Link
            key={i}
            to={b.linkUrl || "/shop"}
            className="group relative rounded-2xl overflow-hidden border border-border min-h-[220px] p-8 flex flex-col justify-between bg-card"
          >
            {b.imageUrl && (
              <>
                <img
                  src={b.imageUrl}
                  alt={b.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 to-black/20" />
              </>
            )}
            <div className={`relative z-10 space-y-2 ${b.imageUrl ? "text-white" : "text-foreground"}`}>
              {b.label && <p className="text-xs font-medium opacity-85">{b.label}</p>}
              <h3 className="font-display font-bold text-2xl whitespace-pre-line">{b.title}</h3>
              {b.subtitle && <p className="text-sm opacity-90 max-w-sm">{b.subtitle}</p>}
            </div>
            <div className={`relative z-10 pt-4 inline-flex items-center gap-1.5 text-sm font-semibold ${b.imageUrl ? "text-white" : "text-primary"}`}>
              <span>{b.linkText || "Explore"}</span>
              <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default PromoBanners;
