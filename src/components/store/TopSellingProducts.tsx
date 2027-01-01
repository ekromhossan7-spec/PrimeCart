import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ProductCard, { type ProductCardData } from "./ProductCard";
import { api } from "@/lib/api";

export interface TopSellingConfig {
  enabled?: boolean;
  title?: string;
  subtitle?: string;
  product_ids?: string[];
}

export const DEFAULT_TOP_SELLING: Required<TopSellingConfig> = {
  enabled: true,
  title: "Top Selling Products",
  subtitle: "Customer favorites hand-picked from our catalog",
  product_ids: [],
};

const TopSellingProducts = () => {
  const [config, setConfig] = useState<Required<TopSellingConfig>>(DEFAULT_TOP_SELLING);
  const [allProducts, setAllProducts] = useState<ProductCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [canScroll, setCanScroll] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Promise.all([
      api<Record<string, any>>("/api/settings?keys=top_selling_settings").catch(() => ({} as Record<string, any>)),
      api<ProductCardData[]>("/api/products?limit=200").catch(() => []),
    ])
      .then(([settings, prods]) => {
        const raw = settings?.top_selling_settings;
        if (raw && typeof raw === "object") {
          setConfig({
            enabled: raw.enabled !== false,
            title: typeof raw.title === "string" && raw.title.trim() ? raw.title : DEFAULT_TOP_SELLING.title,
            subtitle: typeof raw.subtitle === "string" ? raw.subtitle : DEFAULT_TOP_SELLING.subtitle,
            product_ids: Array.isArray(raw.product_ids)
              ? raw.product_ids.map((id: unknown) => String(id)).filter(Boolean)
              : [],
          });
        }
        if (Array.isArray(prods)) setAllProducts(prods);
      })
      .finally(() => setLoading(false));
  }, []);

  const selectedProducts = useMemo(() => {
    if (!config.enabled || config.product_ids.length === 0 || allProducts.length === 0) return [];
    const byId = new Map(allProducts.map((p) => [p.id, p]));
    return config.product_ids
      .map((id) => byId.get(id))
      .filter((p): p is ProductCardData => Boolean(p));
  }, [config.enabled, config.product_ids, allProducts]);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScroll(el.scrollWidth > el.clientWidth + 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [selectedProducts.length, updateScrollState]);

  if (loading || !config.enabled || selectedProducts.length === 0) return null;

  const scrollTrack = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(260, el.clientWidth * 0.75);
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  return (
    <section className="container mx-auto px-4 py-5 sm:py-7">
      <div className="flex items-end justify-between mb-4 sm:mb-5 gap-4">
        <div>
          <h2 className="font-display font-bold text-xl sm:text-2xl text-foreground">
            {config.title}
          </h2>
          <div className="mt-1.5 h-[3px] w-12 rounded-full bg-primary" />
          {config.subtitle && (
            <p className="text-xs sm:text-sm text-muted-foreground mt-1.5">
              {config.subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {canScroll && (
            <div className="hidden sm:flex items-center gap-1.5 mr-1">
              <button
                type="button"
                aria-label="Scroll top selling left"
                onClick={() => scrollTrack(-1)}
                className="h-8 w-8 rounded-full border border-border bg-card text-foreground hover:border-primary hover:text-primary flex items-center justify-center transition-colors shadow-2xs"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Scroll top selling right"
                onClick={() => scrollTrack(1)}
                className="h-8 w-8 rounded-full border border-border bg-card text-foreground hover:border-primary hover:text-primary flex items-center justify-center transition-colors shadow-2xs"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
          <Link
            to="/shop"
            className="text-sm font-medium text-primary hover:underline whitespace-nowrap"
          >
            View all
          </Link>
        </div>
      </div>

      {/* Single horizontal row matching Shop page product card dimensions */}
      <div
        ref={trackRef}
        className="flex flex-nowrap gap-4 sm:gap-6 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {selectedProducts.map((product) => (
          <div
            key={product.id}
            className="snap-start shrink-0 w-[calc(50%-8px)] sm:w-[calc(33.333%-16px)] lg:w-[calc(25%-18px)] flex flex-col"
          >
            <ProductCard product={product} />
          </div>
        ))}
      </div>
    </section>
  );
};

export default TopSellingProducts;
