import { Link, useNavigate } from "react-router-dom";
import { Heart, ShoppingCart, Package } from "lucide-react";
import { useCart } from "@/contexts/CartContext";
import { useWishlist } from "@/contexts/WishlistContext";
import { toast } from "sonner";

export interface ProductCardData {
  id: string;
  name: string;
  slug: string;
  price: number;
  compare_price?: number | null;
  images?: string[] | null;
  sizes?: string[] | null;
  in_stock?: boolean | null;
  stock_quantity?: number | null;
  short_description?: string | null;
  category_id?: string | null;
}

const ProductCard = ({ product }: { product: ProductCardData }) => {
  const { addItem } = useCart();
  const { toggleItem, isInWishlist } = useWishlist();
  const navigate = useNavigate();
  const wishlisted = isInWishlist(product.id);
  const image = product.images?.[0] || "";
  const hasDiscount = product.compare_price && product.compare_price > product.price;
  const discountPct = hasDiscount
    ? Math.round(((product.compare_price! - product.price) / product.compare_price!) * 100)
    : 0;
  const outOfStock = product.in_stock === false;

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (outOfStock) return;
    if (Array.isArray(product.sizes) && product.sizes.length > 0) {
      toast.info("Please select a size first");
      navigate(`/product/${product.slug}`);
      return;
    }
    addItem({
      id: product.id,
      name: product.name,
      slug: product.slug,
      price: product.price,
      image,
    });
    toast.success(`${product.name} added to cart`);
  };

  const handleWish = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleItem({
      id: product.id,
      name: product.name,
      slug: product.slug,
      price: product.price,
      compare_price: product.compare_price,
      image,
    });
    toast.success(wishlisted ? "Removed from wishlist" : "Saved to wishlist");
  };

  return (
    <Link
      to={`/product/${product.slug}`}
      className="group flex flex-col bg-card border border-border rounded-xl overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="relative aspect-square bg-muted overflow-hidden">
        {image ? (
          <img
            src={image}
            alt={product.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground/60 gap-2 p-4 text-center">
            <Package className="h-8 w-8" />
            <span className="text-xs line-clamp-2">{product.name}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleWish}
          aria-label="Toggle wishlist"
          className="absolute top-3 right-3 h-8 w-8 rounded-full bg-background/90 backdrop-blur flex items-center justify-center text-foreground hover:text-primary transition-colors shadow-sm"
        >
          <Heart className={`h-4 w-4 ${wishlisted ? "fill-primary text-primary" : ""}`} />
        </button>

        {hasDiscount && (
          <span className="absolute top-3 left-3 text-xs font-semibold text-primary-foreground bg-primary px-2 py-0.5 rounded-md tabular-nums">
            -{discountPct}%
          </span>
        )}
      </div>

      <div className="p-4 flex flex-col flex-1 gap-2">
        <div className="text-xs text-muted-foreground">
          {outOfStock ? "Out of stock" : "In stock"}
        </div>
        <h3 className="font-semibold text-sm sm:text-base text-foreground line-clamp-2 leading-snug group-hover:text-primary transition-colors">
          {product.name}
        </h3>
        <div className="mt-auto pt-2 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="font-bold text-base text-foreground">
              ৳{Number(product.price).toLocaleString()}
            </span>
            {hasDiscount && (
              <span className="text-xs text-muted-foreground line-through">
                ৳{Number(product.compare_price).toLocaleString()}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={outOfStock}
            onClick={handleAdd}
            aria-label="Add to cart"
            className="inline-flex items-center justify-center h-9 w-9 rounded-xl bg-secondary text-primary border border-primary/15 hover:bg-primary hover:text-primary-foreground disabled:opacity-40 transition-all duration-200 shrink-0 shadow-xs"
          >
            <ShoppingCart className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </Link>
  );
};

export default ProductCard;
