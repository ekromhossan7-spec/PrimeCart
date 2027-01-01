import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Layers } from "lucide-react";
import { api } from "@/lib/api";

interface Category {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
}

const CategorySlider = () => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [paused, setPaused] = useState(false);
  const [canScroll, setCanScroll] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<Category[]>("/api/categories")
      .then((data) => {
        if (Array.isArray(data)) setCategories(data);
      })
      .catch(() => {});
  }, []);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScroll(el.scrollWidth > el.clientWidth + 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [categories.length, updateScrollState]);

  // Smooth horizontal auto-scroll when categories overflow into a carousel
  useEffect(() => {
    if (!canScroll || paused) return;
    const interval = setInterval(() => {
      const el = trackRef.current;
      if (!el) return;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (el.scrollLeft >= maxScroll - 6) {
        el.scrollTo({ left: 0, behavior: "smooth" });
      } else {
        el.scrollBy({ left: 160, behavior: "smooth" });
      }
    }, 3200);
    return () => clearInterval(interval);
  }, [canScroll, paused]);

  if (categories.length === 0) return null;

  const scrollByAmount = (delta: number) => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (delta < 0 && el.scrollLeft <= 4) {
      el.scrollTo({ left: maxScroll, behavior: "smooth" });
    } else if (delta > 0 && el.scrollLeft >= maxScroll - 4) {
      el.scrollTo({ left: 0, behavior: "smooth" });
    } else {
      el.scrollBy({ left: delta, behavior: "smooth" });
    }
  };

  return (
    <section
      className="container mx-auto px-4 pt-5 pb-4 sm:pt-6 sm:pb-5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="flex items-end justify-between mb-3.5 sm:mb-4 gap-4">
        <h2 className="font-display font-bold text-xl sm:text-2xl text-foreground">
          Shop by Category
        </h2>
        <div className="flex items-center gap-2 shrink-0">
          {canScroll && (
            <div className="hidden sm:flex items-center gap-1.5 mr-1">
              <button
                type="button"
                aria-label="Scroll categories left"
                onClick={() => scrollByAmount(-260)}
                className="h-7 w-7 rounded-full border border-border bg-card text-foreground hover:border-primary hover:text-primary flex items-center justify-center transition-colors shadow-2xs"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Scroll categories right"
                onClick={() => scrollByAmount(260)}
                className="h-7 w-7 rounded-full border border-border bg-card text-foreground hover:border-primary hover:text-primary flex items-center justify-center transition-colors shadow-2xs"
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

      {/* Single horizontal row — never wraps into multiple rows */}
      <div
        ref={trackRef}
        className="flex flex-nowrap gap-3 sm:gap-3.5 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {categories.map((cat) => (
          <Link
            key={cat.id}
            to={`/shop?category=${encodeURIComponent(cat.slug)}`}
            className="group snap-start shrink-0 w-[108px] sm:w-[122px] flex flex-col items-center text-center gap-2 p-2.5 rounded-xl border border-border bg-card hover:border-primary/45 hover:shadow-sm transition-all duration-200"
          >
            <div className="h-[78px] w-[78px] sm:h-[88px] sm:w-[88px] rounded-lg bg-muted/70 overflow-hidden flex items-center justify-center shrink-0">
              {cat.image_url ? (
                <img
                  src={cat.image_url}
                  alt={cat.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-200"
                />
              ) : (
                <Layers className="h-8 w-8 text-muted-foreground" />
              )}
            </div>
            <span className="text-xs sm:text-[13px] font-medium text-foreground group-hover:text-primary line-clamp-1 w-full px-0.5 leading-tight">
              {cat.name}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default CategorySlider;
