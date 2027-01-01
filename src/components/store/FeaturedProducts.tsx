import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import ProductCard, { type ProductCardData } from "./ProductCard";
import { api } from "@/lib/api";

const FeaturedProducts = () => {
  const [products, setProducts] = useState<ProductCardData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<ProductCardData[]>("/api/products?featured=true&limit=8")
      .then((data) => { if (Array.isArray(data)) setProducts(data); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (!loading && products.length === 0) return null;

  return (
    <section className="container mx-auto px-4 py-6 sm:py-8">
      <div className="flex items-end justify-between mb-5 gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Featured Gadgets</h2>
          <p className="text-sm text-muted-foreground mt-1">Hand-picked tech favorites ready to ship</p>
        </div>
        <Link to="/shop" className="text-sm font-medium text-primary hover:underline whitespace-nowrap">
          Explore shop
        </Link>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="aspect-[3/4] rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </section>
  );
};

export default FeaturedProducts;
