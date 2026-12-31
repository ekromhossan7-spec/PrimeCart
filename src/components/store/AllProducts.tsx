import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package } from "lucide-react";
import ProductCard, { type ProductCardData } from "./ProductCard";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

const AllProducts = () => {
  const [products, setProducts] = useState<ProductCardData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<ProductCardData[]>("/api/products?limit=12")
      .then((data) => { if (Array.isArray(data)) setProducts(data); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <section className="container mx-auto px-4 py-12">
      <div className="flex items-end justify-between mb-6 gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl sm:text-3xl text-foreground">All Products</h2>
          <p className="text-sm text-muted-foreground mt-1">Browse the latest additions to our catalog</p>
        </div>
        <Link to="/shop" className="text-sm font-medium text-primary hover:underline whitespace-nowrap">
          View catalog
        </Link>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="aspect-[3/4] rounded-xl bg-muted animate-pulse" />
          ))}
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

export default AllProducts;
