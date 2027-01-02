import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ProductCard, { type ProductCardData } from "./ProductCard";
import { api } from "@/lib/api";

export type TopSellingMode = "manual" | "auto" | "hybrid";
export type TopSellingPeriod = "7d" | "30d" | "all";

export interface TopSellingConfig {
  enabled?: boolean;
  title?: string;
  subtitle?: string;
  mode?: TopSellingMode;
  period?: TopSellingPeriod;
  auto_limit?: number;
  product_ids?: string[];
}

interface RankingItem {
  rank: number;
  units_sold: number;
  order_count: number;
  product: ProductCardData;
}

export const DEFAULT_TOP_SELLING: Required<TopSellingConfig> = {
  enabled: true,
  title: "Top Selling Products",
  subtitle: "Most popular picks based on verified customer orders",
  mode: "hybrid",
  period: "30d",
  auto_limit: 8,
  product_ids: [],
};

const TopSellingProducts = () => {
  const [config, setConfig] = useState<Required<TopSellingConfig>>(DEFAULT_TOP_SELLING);
  const [allProducts, setAllProducts] = useState<ProductCardData[]>([]);
  const [autoRanked, setAutoRanked] = useState<ProductCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [canScroll, setCanScroll] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const settings = await api<Record<string, any>>(
          "/api/settings?keys=top_selling_settings"
        ).catch(() => ({} as Record<string, any>));

        const raw = settings?.top_selling_settings;
        const nextConfig: Required<TopSellingConfig> =
          raw && typeof raw === "object"
            ? {
                enabled: raw.enabled !== false,
                title:
                  typeof raw.title === "string" && raw.title.trim()
                    ? raw.title
                    : DEFAULT_TOP_SELLING.title,
                subtitle:
                  typeof raw.subtitle === "string"
                    ? raw.subtitle
                    : DEFAULT_TOP_SELLING.subtitle,
                mode:
                  raw.mode === "manual" || raw.mode === "auto" || raw.mode === "hybrid"
                    ? raw.mode
                    : raw.product_ids && Array.isArray(raw.product_ids) && raw.product_ids.length > 0
                      ? "hybrid"
                      : "auto",
                period:
                  raw.period === "7d" || raw.period === "30d" || raw.period === "all"
                    ? raw.period
                    : "30d",
                auto_limit: Math.min(Math.max(Math.round(Number(raw.auto_limit) || 8), 1), 24),
                product_ids: Array.isArray(raw.product_ids)
                  ? raw.product_ids.map((id: unknown) => String(id)).filter(Boolean)
                  : [],
              }
            : DEFAULT_TOP_SELLING;

        if (!active) return;
        setConfig(nextConfig);

        if (!nextConfig.enabled) return;

        const [prods, ranking] = await Promise.all([
          nextConfig.mode !== "auto"
            ? api<ProductCardData[]>("/api/products?limit=200").catch(() => [])
            : Promise.resolve([]),
          nextConfig.mode !== "manual"
            ? api<{ items?: RankingItem[] }>(
                `/api/products/top-selling-ranking?period=${nextConfig.period}&limit=${nextConfig.auto_limit}`
              ).catch(() => ({ items: [] }))
            : Promise.resolve({ items: [] }),
        ]);

        if (!active) return;
        if (Array.isArray(prods)) setAllProducts(prods);
        if (Array.isArray(ranking?.items)) {
          setAutoRanked(ranking.items.map((r) => r.product).filter(Boolean));
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const displayProducts = useMemo(() => {
    if (!config.enabled) return [];
    const byId = new Map(allProducts.map((p) => [p.id, p]));
    const manualList = config.product_ids
      .map((id) => byId.get(id))
      .filter((p): p is ProductCardData => Boolean(p));

    if (config.mode === "manual") return manualList;
    if (config.mode === "auto") return autoRanked.slice(0, config.auto_limit);

    // Hybrid: manual picks first, then auto-ranked without duplicates
    const seen = new Set(manualList.map((p) => p.id));
    const combined = [...manualList];
    for (const p of autoRanked) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      combined.push(p);
      if (combined.length >= Math.max(config.auto_limit, manualList.length)) break;
    }
    return combined;
  }, [config, allProducts, autoRanked]);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScroll(el.scrollWidth > el.clientWidth + 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [displayProducts.length, updateScrollState]);

  if (loading || !config.enabled || displayProducts.length === 0) return null;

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
        {displayProducts.map((product) => (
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
