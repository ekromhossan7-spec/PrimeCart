import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, SlidersHorizontal, Layers, LayoutGrid } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
import ProductCard, { type ProductCardData } from "@/components/store/ProductCard";
import DualRangeSlider from "@/components/store/DualRangeSlider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

interface Category {
  id: string;
  name: string;
  slug: string;
  image_url?: string | null;
}

interface FullProduct extends ProductCardData {
  category_id: string | null;
}

const Shop = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState<FullProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [sort, setSort] = useState("newest");
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 100000]);
  const [maxPrice, setMaxPrice] = useState(100000);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const activeCategorySlug = searchParams.get("category") || "";

  useEffect(() => {
    Promise.all([
      api<FullProduct[]>("/api/products?limit=500"),
      api<Category[]>("/api/categories"),
    ])
      .then(([p, c]) => {
        const list = Array.isArray(p) ? p : [];
        setProducts(list);
        setCategories(Array.isArray(c) ? c : []);
        const highest = list.reduce((m, item) => Math.max(m, Number(item.price || 0)), 0);
        const cap = Math.max(1000, Math.ceil(highest / 500) * 500);
        setMaxPrice(cap);
        setPriceRange([0, cap]);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setSearch(searchParams.get("search") || "");
  }, [searchParams]);

  const activeCategory = categories.find((c) => c.slug === activeCategorySlug);

  const filtered = useMemo(() => {
    let list = products.filter((p) => {
      if (activeCategory && p.category_id !== activeCategory.id) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (!p.name.toLowerCase().includes(q) && !(p.short_description || "").toLowerCase().includes(q)) return false;
      }
      if (p.price < priceRange[0] || p.price > priceRange[1]) return false;
      return true;
    });
    if (sort === "price_asc") list = [...list].sort((a, b) => a.price - b.price);
    else if (sort === "price_desc") list = [...list].sort((a, b) => b.price - a.price);
    return list;
  }, [products, activeCategory, search, priceRange, sort]);

  const selectCategory = (slug: string) => {
    const next = new URLSearchParams(searchParams);
    if (slug) next.set("category", slug);
    else next.delete("category");
    setSearchParams(next);
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h1 className="font-display font-bold text-3xl text-foreground">
              {activeCategory ? activeCategory.name : "Shop All Gadgets"}
            </h1>
            <p className="text-sm text-muted-foreground mt-1 tabular-nums">
              {filtered.length} product{filtered.length === 1 ? "" : "s"} available
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products..."
                className="pl-9"
              />
            </div>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              aria-label="Sort products"
            >
              <option value="newest">Newest</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          <aside className="space-y-6">
            <div className="border border-border rounded-xl p-5 space-y-4 bg-card">
              <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
                <SlidersHorizontal className="h-4 w-4 text-primary" />
                <span>Categories</span>
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => selectCategory("")}
                  className={`flex items-center gap-3 w-full text-left px-2.5 py-1.5 rounded-lg text-sm transition-colors ${!activeCategorySlug ? "bg-secondary text-primary font-semibold" : "text-muted-foreground hover:text-foreground hover:bg-muted/40"}`}
                >
                  <span className="h-8 w-8 rounded-lg bg-muted/80 border border-border/50 flex items-center justify-center shrink-0">
                    <LayoutGrid className="h-4 w-4" />
                  </span>
                  <span className="truncate">All Categories</span>
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => selectCategory(cat.slug)}
                    className={`flex items-center gap-3 w-full text-left px-2.5 py-1.5 rounded-lg text-sm transition-colors ${activeCategorySlug === cat.slug ? "bg-secondary text-primary font-semibold" : "text-muted-foreground hover:text-foreground hover:bg-muted/40"}`}
                  >
                    <span className="h-8 w-8 rounded-lg bg-muted border border-border/50 overflow-hidden flex items-center justify-center shrink-0">
                      {cat.image_url && !brokenImages[cat.id] ? (
                        <img
                          src={cat.image_url}
                          alt={cat.name}
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenImages((prev) => ({ ...prev, [cat.id]: true }))}
                          className="w-full h-full object-cover object-center"
                        />
                      ) : (
                        <Layers className="h-4 w-4 text-muted-foreground" />
                      )}
                    </span>
                    <span className="truncate">{cat.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="border border-border rounded-xl p-5 space-y-4 bg-card">
              <h3 className="font-semibold text-sm text-foreground">Price Range</h3>
              <DualRangeSlider min={0} max={maxPrice} value={priceRange} onChange={setPriceRange} />
              <Button variant="ghost" size="sm" className="w-full" onClick={() => { setPriceRange([0, maxPrice]); setSearch(""); selectCategory(""); }}>
                Reset Filters
              </Button>
            </div>
          </aside>

          <div className="lg:col-span-3">
            {loading ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-5">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="aspect-[3/4] rounded-xl bg-muted animate-pulse" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="border border-border rounded-xl p-12 text-center text-muted-foreground bg-card">
                No products match your current filters.
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-5">
                {filtered.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
      <Footer />
      <LiveChat />
    </div>
  );
};

export default Shop;
