import { Link } from "react-router-dom";
import { Heart, Trash2, ShoppingCart } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
import { Button } from "@/components/ui/button";
import { useWishlist } from "@/contexts/WishlistContext";
import { useCart } from "@/contexts/CartContext";
import { toast } from "sonner";

const Wishlist = () => {
  const { items, removeItem } = useWishlist();
  const { addItem } = useCart();

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-10">
        <h1 className="font-display font-bold text-3xl text-foreground mb-8">My Wishlist</h1>
        {items.length === 0 ? (
          <div className="border border-dashed border-border rounded-2xl p-16 text-center space-y-4">
            <Heart className="h-12 w-12 text-muted-foreground mx-auto" />
            <h2 className="font-semibold text-xl">No saved items yet</h2>
            <Button asChild><Link to="/shop">Explore Shop</Link></Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {items.map((item) => (
              <div key={item.id} className="border border-border rounded-xl overflow-hidden bg-card flex flex-col">
                <Link to={`/product/${item.slug}`} className="aspect-square bg-muted overflow-hidden">
                  {item.image && <img src={item.image} alt={item.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />}
                </Link>
                <div className="p-4 flex flex-col flex-1 gap-2">
                  <Link to={`/product/${item.slug}`} className="font-semibold text-sm text-foreground hover:text-primary line-clamp-2">{item.name}</Link>
                  <p className="font-bold text-primary tabular-nums">৳{item.price.toLocaleString()}</p>
                  <div className="mt-auto pt-2 flex gap-2">
                    <Button
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => {
                        addItem({ id: item.id, name: item.name, slug: item.slug, price: item.price, image: item.image });
                        toast.success("Added to cart");
                      }}
                    >
                      <ShoppingCart className="h-3.5 w-3.5" strokeWidth={2.2} /> Add
                    </Button>
                    <Button size="icon" variant="outline" onClick={() => removeItem(item.id)} aria-label="Remove">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
      <Footer />
      <LiveChat />
    </div>
  );
};

export default Wishlist;
