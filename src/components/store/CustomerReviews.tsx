import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { api } from "@/lib/api";

interface HomeReview {
  name: string;
  rating: number;
  comment: string;
  role?: string;
}

const CustomerReviews = () => {
  const [reviews, setReviews] = useState<HomeReview[]>([]);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=homepage_reviews")
      .then((res) => {
        if (Array.isArray(res.homepage_reviews) && res.homepage_reviews.length > 0) {
          setReviews(res.homepage_reviews);
        }
      })
      .catch(() => {});
  }, []);

  if (reviews.length === 0) return null;

  return (
    <section className="container mx-auto px-4 py-12">
      <div className="text-center mb-8">
        <h2 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Customer Stories</h2>
        <p className="text-sm text-muted-foreground mt-1">Feedback from shoppers across the country</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {reviews.map((r, i) => (
          <div key={i} className="rounded-2xl border border-border bg-card p-6 space-y-3">
            <div className="flex items-center gap-1">
              {Array.from({ length: 5 }).map((_, s) => (
                <Star key={s} className={`h-4 w-4 ${s < r.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} />
              ))}
            </div>
            <p className="text-sm text-foreground leading-relaxed">"{r.comment}"</p>
            <div className="text-xs text-muted-foreground pt-1">
              <span className="font-semibold text-foreground">{r.name}</span>
              {r.role && <> <span aria-hidden="true">·</span> {r.role}</>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

export default CustomerReviews;
