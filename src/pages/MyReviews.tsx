import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";

const MyReviews = () => {
  const { user, loading } = useAuth();
  const [reviews, setReviews] = useState<any[]>([]);

  useEffect(() => {
    if (!user) return;
    api<any[]>("/api/account/reviews")
      .then((res) => { if (Array.isArray(res)) setReviews(res); })
      .catch(() => {});
  }, [user]);

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar /><Header />
      <main className="flex-1 container mx-auto px-4 py-10 max-w-3xl space-y-6">
        <h1 className="font-display font-bold text-3xl text-foreground">My Reviews</h1>
        {!loading && !user ? (
          <div className="border border-border rounded-xl p-10 text-center space-y-3 bg-card">
            <p className="text-muted-foreground text-sm">Please sign in to see your reviews.</p>
            <Button asChild><Link to="/login">Sign In</Link></Button>
          </div>
        ) : reviews.length === 0 ? (
          <div className="border border-border rounded-xl p-10 text-center text-muted-foreground bg-card">
            No reviews submitted yet.
          </div>
        ) : (
          <div className="space-y-4">
            {reviews.map((rv) => (
              <div key={rv.id} className="border border-border rounded-xl p-5 bg-card space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex gap-0.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} className={`h-4 w-4 ${i < rv.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} />
                    ))}
                  </div>
                  <span className="text-xs text-muted-foreground">{new Date(rv.created_at).toLocaleDateString()}</span>
                </div>
                <p className="text-sm text-foreground">{rv.comment}</p>
              </div>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default MyReviews;
