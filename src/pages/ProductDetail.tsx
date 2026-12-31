import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Heart, ShoppingCart, Star, Minus, Plus, Package, ChevronRight } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
import ReviewForm from "@/components/store/ReviewForm";
import { Button } from "@/components/ui/button";
import { useCart } from "@/contexts/CartContext";
import { useWishlist } from "@/contexts/WishlistContext";
import { api } from "@/lib/api";
import { trackEvent } from "@/lib/tracking";
import { toast } from "sonner";

interface Product {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  short_description: string | null;
  price: number;
  compare_price: number | null;
  images: string[];
  color_variants: Array<{ name: string; hex: string; image?: string }>;
  sizes: string[];
  specifications: Record<string, string>;
  sku: string | null;
  in_stock: boolean;
  stock_quantity: number;
}

interface Review {
  id: string;
  reviewer_name: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

const ProductDetail = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { addItem } = useCart();
  const { toggleItem, isInWishlist } = useWishlist();

  const [product, setProduct] = useState<Product | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState("");
  const [selectedColor, setSelectedColor] = useState<string | undefined>();
  const [selectedSize, setSelectedSize] = useState<string | undefined>();
  const [sizeError, setSizeError] = useState(false);
  const [qty, setQty] = useState(1);

  const loadProduct = async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const res = await api<{ product: Product; reviews: Review[] }>(`/api/products/${encodeURIComponent(slug)}`);
      setProduct(res.product);
      setReviews(res.reviews || []);
      setActiveImage(res.product.images?.[0] || "");
      setSelectedColor(res.product.color_variants?.[0]?.name);
      setSelectedSize(undefined);
      setSizeError(false);
      trackEvent("product_view", {
        productId: res.product.id,
        contentName: res.product.name,
        value: res.product.price,
      });
    } catch {
      setProduct(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProduct();
  }, [slug]);

  const refreshReviews = async () => {
    if (!product) return;
    const list = await api<Review[]>(`/api/products/${product.id}/reviews`).catch(() => []);
    setReviews(list);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-transparent">
        <TopBar /><Header />
        <main className="flex-1 container mx-auto px-4 py-12">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
            <div className="aspect-square rounded-2xl bg-muted animate-pulse" />
            <div className="space-y-4">
              <div className="h-8 w-2/3 bg-muted rounded animate-pulse" />
              <div className="h-6 w-1/3 bg-muted rounded animate-pulse" />
              <div className="h-24 w-full bg-muted rounded animate-pulse" />
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen flex flex-col bg-transparent">
        <TopBar /><Header />
        <main className="flex-1 container mx-auto px-4 py-20 text-center space-y-4">
          <h1 className="font-display font-bold text-2xl">Product Not Found</h1>
          <Button asChild><Link to="/shop">Back to Shop</Link></Button>
        </main>
        <Footer />
      </div>
    );
  }

  const avgRating = reviews.length > 0 ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
  const wishlisted = isInWishlist(product.id);
  const specEntries = Object.entries(product.specifications || {});

  const handleAdd = (goCart = false) => {
    if (!product.in_stock) return;
    if (Array.isArray(product.sizes) && product.sizes.length > 0 && !selectedSize) {
      setSizeError(true);
      toast.error("Please select a size before adding to cart");
      return;
    }
    setSizeError(false);
    addItem({
      id: product.id,
      name: product.name,
      slug: product.slug,
      price: product.price,
      image: activeImage || product.images?.[0] || "",
      color: selectedColor,
      size: selectedSize,
    }, qty);
    if (goCart) navigate("/cart");
    else toast.success("Added to cart");
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-8 space-y-12">
        <nav className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Link to="/" className="hover:text-primary">Home</Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link to="/shop" className="hover:text-primary">Shop</Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-foreground truncate">{product.name}</span>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-start">
          <div className="space-y-4">
            <div className="aspect-square rounded-2xl border border-border bg-muted overflow-hidden flex items-center justify-center">
              {activeImage ? (
                <img src={activeImage} alt={product.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                <Package className="h-16 w-16 text-muted-foreground/40" />
              )}
            </div>
            {product.images?.length > 1 && (
              <div className="flex gap-3 overflow-x-auto pb-1">
                {product.images.map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setActiveImage(img)}
                    className={`h-20 w-20 rounded-xl overflow-hidden border-2 shrink-0 ${activeImage === img ? "border-primary" : "border-border"}`}
                  >
                    <img src={img} alt={`${product.name} ${i + 1}`} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-6 lg:sticky lg:top-24">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{product.in_stock ? "In Stock" : "Out of Stock"}</span>
                {product.sku && <><span aria-hidden="true">·</span><span>SKU: {product.sku}</span></>}
                {reviews.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {avgRating.toFixed(1)} ({reviews.length})
                    </span>
                  </>
                )}
              </div>
              <h1 className="font-display font-bold text-3xl text-foreground">{product.name}</h1>
              <div className="flex items-baseline gap-3 pt-1 tabular-nums">
                <span className="text-3xl font-bold text-primary">৳{product.price.toLocaleString()}</span>
                {product.compare_price && product.compare_price > product.price && (
                  <span className="text-lg text-muted-foreground line-through">৳{product.compare_price.toLocaleString()}</span>
                )}
              </div>
              {product.short_description && (
                <p className="text-sm text-muted-foreground leading-relaxed pt-2">{product.short_description}</p>
              )}
            </div>

            {product.color_variants?.length > 0 && (
              <div className="space-y-2">
                <span className="text-sm font-medium text-foreground">Color: {selectedColor}</span>
                <div className="flex flex-wrap gap-2">
                  {product.color_variants.map((cv) => (
                    <button
                      key={cv.name}
                      type="button"
                      onClick={() => {
                        setSelectedColor(cv.name);
                        if (cv.image) setActiveImage(cv.image);
                      }}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${selectedColor === cv.name ? "border-primary bg-secondary text-foreground font-medium" : "border-border text-muted-foreground hover:border-foreground"}`}
                    >
                      <span className="h-3.5 w-3.5 rounded-full border border-border" style={{ backgroundColor: cv.hex }} />
                      {cv.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {product.sizes?.length > 0 && (
              <div className={`space-y-2.5 p-3 -mx-3 rounded-xl transition-colors ${sizeError ? "bg-destructive/5 ring-1 ring-destructive/40" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    Size: <span className={selectedSize ? "text-primary font-bold" : "text-muted-foreground font-normal"}>{selectedSize || "Select a size"}</span>
                  </span>
                  {sizeError && (
                    <span className="text-xs font-medium text-destructive">Required</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {product.sizes.map((sz) => {
                    const active = selectedSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => {
                          setSelectedSize(sz);
                          setSizeError(false);
                        }}
                        aria-pressed={active}
                        className={`min-w-[3.25rem] h-10 px-4 rounded-lg border text-sm font-semibold transition-all duration-150 ${
                          active
                            ? "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/25"
                            : "border-border bg-background text-foreground hover:border-primary hover:text-primary"
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center gap-4 pt-2">
              <div className="inline-flex items-center border border-border rounded-lg">
                <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="h-10 w-10 flex items-center justify-center hover:bg-muted" aria-label="Decrease quantity">
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-10 text-center text-sm font-semibold tabular-nums">{qty}</span>
                <button type="button" onClick={() => setQty((q) => q + 1)} className="h-10 w-10 flex items-center justify-center hover:bg-muted" aria-label="Increase quantity">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              <Button disabled={!product.in_stock} className="flex-1 gap-2" size="lg" onClick={() => handleAdd(false)}>
                <ShoppingCart className="h-4 w-4" strokeWidth={2.2} />
                Add to Cart
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 shrink-0"
                onClick={() => {
                  toggleItem({ id: product.id, name: product.name, slug: product.slug, price: product.price, compare_price: product.compare_price, image: product.images?.[0] || "" });
                  toast.success(wishlisted ? "Removed from wishlist" : "Saved to wishlist");
                }}
                aria-label="Toggle wishlist"
              >
                <Heart className={`h-5 w-5 ${wishlisted ? "fill-primary text-primary" : ""}`} />
              </Button>
            </div>

            <Button disabled={!product.in_stock} variant="secondary" size="lg" className="w-full" onClick={() => handleAdd(true)}>
              Order Now
            </Button>

            {product.description && (
              <div className="border-t border-border pt-6 space-y-2">
                <h2 className="font-semibold text-base text-foreground">Description</h2>
                <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">{product.description}</p>
              </div>
            )}

            {specEntries.length > 0 && (
              <div className="border-t border-border pt-6 space-y-3">
                <h2 className="font-semibold text-base text-foreground">Specifications</h2>
                <div className="rounded-xl border border-border overflow-hidden">
                  {specEntries.map(([k, v]) => (
                    <div key={k} className="grid grid-cols-2 px-4 py-2.5 text-sm border-b last:border-b-0 border-border">
                      <span className="text-muted-foreground">{k}</span>
                      <span className="font-medium text-foreground">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <section className="border-t border-border pt-10 space-y-6 max-w-3xl">
          <h2 className="font-display font-bold text-2xl text-foreground">Customer Reviews ({reviews.length})</h2>
          <ReviewForm productId={product.id} onSubmitted={refreshReviews} />
          <div className="space-y-4">
            {reviews.map((rv) => (
              <div key={rv.id} className="border border-border rounded-xl p-5 bg-card space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-foreground">{rv.reviewer_name}</span>
                  <span className="text-xs text-muted-foreground">{new Date(rv.created_at).toLocaleDateString()}</span>
                </div>
                <div className="flex items-center gap-0.5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} className={`h-3.5 w-3.5 ${i < rv.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} />
                  ))}
                </div>
                {rv.comment && <p className="text-sm text-muted-foreground">{rv.comment}</p>}
              </div>
            ))}
          </div>
        </section>
      </main>
      <Footer />
      <LiveChat />
    </div>
  );
};

export default ProductDetail;
