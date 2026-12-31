import { useState } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

const ReviewForm = ({ productId, onSubmitted }: { productId: string; onSubmitted: () => void }) => {
  const { user } = useAuth();
  const [name, setName] = useState(user?.full_name || "");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter your name");
      return;
    }
    setSubmitting(true);
    try {
      await api("/api/reviews", {
        method: "POST",
        body: JSON.stringify({ product_id: productId, reviewer_name: name.trim(), rating, comment: comment.trim() }),
      });
      toast.success("Thank you for your review!");
      setComment("");
      onSubmitted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit review");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="border border-border rounded-xl p-5 space-y-4 bg-card">
      <h3 className="font-semibold text-base text-foreground">Write a Review</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Your Name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your name" required />
        </div>
        <div className="space-y-1.5">
          <Label>Rating</Label>
          <div className="flex items-center gap-1 h-10">
            {[1, 2, 3, 4, 5].map((star) => (
              <button key={star} type="button" onClick={() => setRating(star)} aria-label={`Rate ${star} stars`}>
                <Star className={`h-5 w-5 ${star <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Comment</Label>
        <Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Share your experience with this product..." />
      </div>
      <Button type="submit" disabled={submitting}>
        {submitting ? "Submitting..." : "Submit Review"}
      </Button>
    </form>
  );
};

export default ReviewForm;
