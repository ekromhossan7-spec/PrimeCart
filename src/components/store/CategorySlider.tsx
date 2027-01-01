import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layers } from "lucide-react";
import { api } from "@/lib/api";

interface Category {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
}

const CategorySlider = () => {
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    api<Category[]>("/api/categories")
      .then((data) => { if (Array.isArray(data)) setCategories(data); })
      .catch(() => {});
  }, []);

  if (categories.length === 0) return null;

  return (
    <section className="container mx-auto px-4 pt-6 pb-4 sm:pt-7 sm:pb-5">
      <div className="flex items-end justify-between mb-4 sm:mb-5 gap-4">
        <h2 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Shop by Category</h2>
        <Link to="/shop" className="text-sm font-medium text-primary hover:underline whitespace-nowrap">
          View all
        </Link>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
        {categories.map((cat) => (
          <Link
            key={cat.id}
            to={`/shop?category=${encodeURIComponent(cat.slug)}`}
            className="group flex flex-col items-center text-center gap-3 p-4 rounded-xl border border-border bg-card hover:border-primary/40 hover:shadow-sm transition-all"
          >
            <div className="h-16 w-16 rounded-xl bg-muted overflow-hidden flex items-center justify-center shrink-0">
              {cat.image_url ? (
                <img
                  src={cat.image_url}
                  alt={cat.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                />
              ) : (
                <Layers className="h-6 w-6 text-muted-foreground" />
              )}
            </div>
            <span className="text-sm font-medium text-foreground group-hover:text-primary line-clamp-1">
              {cat.name}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default CategorySlider;
