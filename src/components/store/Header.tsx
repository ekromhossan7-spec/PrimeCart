import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Search, ShoppingCart, Heart, User, Menu, X, ShieldCheck } from "lucide-react";
import { useCart } from "@/contexts/CartContext";
import { useWishlist } from "@/contexts/WishlistContext";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import BrandMark from "@/components/BrandMark";

const Header = () => {
  const { totalItems } = useCart();
  const { items: wishlistItems } = useWishlist();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [query, setQuery] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      navigate(`/shop?search=${encodeURIComponent(trimmed)}`);
      setSearchOpen(false);
    }
  };

  const navLinks = [
    { label: "Home", to: "/" },
    { label: "Shop", to: "/shop" },
    { label: "Track Order", to: "/track-order" },
    { label: "About", to: "/about" },
    { label: "Contact", to: "/contact" },
  ];

  return (
    <header className="sticky top-0 z-40 bg-background/95 backdrop-blur border-b border-border">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            className="md:hidden p-2 -ml-2 text-foreground hover:text-primary"
            onClick={() => setMobileMenu((v) => !v)}
            aria-label="Toggle menu"
          >
            {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <Link to="/" className="whitespace-nowrap shrink-0 group py-1">
            <BrandMark size="md" showTagline />
          </Link>
        </div>

        <nav className="hidden md:flex items-center gap-8 lg:gap-10 text-[15px] font-normal tracking-[0.01em] text-foreground/80">
          {navLinks.map((link) => {
            const isActive = link.to === "/" ? pathname === "/" : pathname.startsWith(link.to);
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`relative py-1.5 whitespace-nowrap shrink-0 transition-colors duration-200 hover:text-primary after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[2px] after:w-full after:rounded-full after:bg-primary after:origin-center after:transition-transform after:duration-200 hover:after:scale-x-100 ${
                  isActive ? "text-primary font-medium after:scale-x-100" : "after:scale-x-0"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className="p-2 text-foreground hover:text-primary transition-colors rounded-md"
            aria-label="Search products"
          >
            <Search className="h-5 w-5" />
          </button>

          <Link
            to="/wishlist"
            className="relative p-2 text-foreground hover:text-primary transition-colors rounded-md"
            aria-label="Wishlist"
          >
            <Heart className="h-5 w-5" />
            {wishlistItems.length > 0 && (
              <span className="absolute top-0.5 right-0.5 h-4 min-w-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold flex items-center justify-center tabular-nums">
                {wishlistItems.length}
              </span>
            )}
          </Link>

          <Link
            to="/cart"
            className="relative inline-flex items-center justify-center h-10 w-10 rounded-xl bg-secondary text-primary hover:bg-primary hover:text-primary-foreground transition-all duration-200 shadow-sm border border-primary/15"
            aria-label="Shopping cart"
          >
            <ShoppingCart className="h-5 w-5" strokeWidth={2.2} />
            {totalItems > 0 && (
              <span className="absolute -top-1.5 -right-1.5 h-5 min-w-5 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-background shadow">
                {totalItems}
              </span>
            )}
          </Link>

          {user?.isAdmin && (
            <Link
              to="/admin"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-secondary text-secondary-foreground hover:bg-primary hover:text-primary-foreground text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin
            </Link>
          )}

          <Link
            to={user ? "/account" : "/login"}
            className="p-2 text-foreground hover:text-primary transition-colors rounded-md"
            aria-label={user ? "Account" : "Sign in"}
          >
            <User className="h-5 w-5" />
          </Link>
        </div>
      </div>

      {searchOpen && (
        <div className="border-t border-border bg-background py-3">
          <form onSubmit={handleSearch} className="container mx-auto px-4 flex gap-2 max-w-2xl">
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search gadgets, audio gear, smartwatches..."
              className="flex-1"
            />
            <Button type="submit" className="whitespace-nowrap">Search</Button>
          </form>
        </div>
      )}

      {mobileMenu && (
        <div className="md:hidden border-t border-border bg-background px-4 py-4 space-y-2">
          {navLinks.map((link) => {
            const isActive = link.to === "/" ? pathname === "/" : pathname.startsWith(link.to);
            return (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setMobileMenu(false)}
                className={`block py-2.5 text-[15px] transition-colors hover:text-primary ${
                  isActive ? "text-primary font-medium" : "font-normal text-foreground"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
          {user?.isAdmin && (
            <Link
              to="/admin"
              onClick={() => setMobileMenu(false)}
              className="block py-2 text-sm font-semibold text-primary"
            >
              Admin Panel
            </Link>
          )}
        </div>
      )}
    </header>
  );
};

export default Header;
