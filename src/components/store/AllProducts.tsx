import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Package } from "lucide-react";
import ProductCard, { type ProductCardData } from "./ProductCard";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

interface Category {
  id: string;
  name: string;
  slug: string;
}

const MAX_CATEGORIES = 4;
const PRODUCTS_PER_CATEGORY = 4;

const AllProducts = () => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<ProductCardData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api<Category[]>("/api/categories").catch(() => []),
      api<ProductCardData[]>("/api/products?limit=100").catch(() => []),
    ])
      .then(([cats, prods]) => {
        if (Array.isArray(cats)) setCategories(cats);
        if (Array.isArray(prods)) setProducts(prods);
      })
      .finally(() => setLoading(false));
  }, []);

  const categorySections = useMemo(() => {
    if (categories.length === 0 || products.length === 0) return [];
    const grouped: Array<{ category: Category; items: ProductCardData[] }> = [];
    for (const cat of categories) {
      const items = products
        .filter((p) => p.category_id === cat.id)
        .slice(0, PRODUCTS_PER_CATEGORY);
      if (items.length > 0) {
        grouped.push({ category: cat, items });
      }
      if (grouped.length >= MAX_CATEGORIES) break;
    }
    return grouped;
  }, [categories, products]);

  return (
    <section className="container mx-auto px-4 py-8 sm:py-10 space-y-10 sm:space-y-12">
      {loading ? (
        <div className="space-y-6">
          <div className="space-y-2">
            <div className="h-7 w-40 rounded bg-muted animate-pulse" />
            <div className="h-1 w-12 rounded-full bg-primary/30" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="aspect-[3/4] rounded-xl bg-muted animate-pulse" />
            ))}
          </div>
        </div>
      ) : products.length === 0 ? (
        <div className="border border-dashed border-border rounded-2xl p-12 text-center space-y-3 bg-muted/20">
          <Package className="h-10 w-10 text-muted-foreground mx-auto" />
          <h3 className="font-semibold text-lg text-foreground">Catalog is ready for products</h3>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Register the first account to access the Admin Panel and add categories, products, sliders, and store content directly into Turso Database.
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <Button asChild size="sm"><Link to="/register">Create Admin Account</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/admin">Open Admin Panel</Link></Button>
          </div>
        </div>
      ) : categorySections.length > 0 ? (
        <>
          {categorySections.map(({ category, items }) => (
            <div key={category.id} className="space-y-5">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="font-display font-bold text-xl sm:text-2xl text-foreground">
                    {category.name}
                  </h2>
                  <div className="mt-1.5 h-[3px] w-12 rounded-full bg-primary" />
                </div>
                <Link
                  to={`/shop?category=${encodeURIComponent(category.slug)}`}
                  className="text-sm font-medium text-primary hover:underline whitespace-nowrap"
                >
                  View all
                </Link>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
                {items.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            </div>
          ))}

          <div className="pt-2 flex justify-center">
            <Link
              to="/shop"
              className="inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground px-8 py-3 text-sm sm:text-[15px] font-semibold shadow-sm hover:opacity-95 hover:-translate-y-0.5 transition-all duration-200"
            >
              Browse All Products
            </Link>
          </div>
        </>
      ) : (
        <>
          <div className="space-y-5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-xl sm:text-2xl text-foreground">
                  All Products
                </h2>
                <div className="mt-1.5 h-[3px] w-12 rounded-full bg-primary" />
              </div>
              <Link to="/shop" className="text-sm font-medium text-primary hover:underline whitespace-nowrap">
                View catalog
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
              {products.slice(0, 8).map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </div>

          <div className="pt-2 flex justify-center">
            <Link
              to="/shop"
              className="inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground px-8 py-3 text-sm sm:text-[15px] font-semibold shadow-sm hover:opacity-95 hover:-translate-y-0.5 transition-all duration-200"
            >
              Browse All Products
            </Link>
          </div>
        </>
      )}
    </section>
  );
};

export default AllProducts;
