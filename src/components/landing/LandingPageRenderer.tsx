import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  ChevronDown,
  Minus,
  Plus,
  ShieldCheck,
  Star,
  Truck,
  ShoppingBag,
  Sparkles,
  Tag,
} from "lucide-react";
import BrandMark from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { buildOrderAttribution, trackEvent } from "@/lib/tracking";
import {
  isSafeMediaUrl,
  type LandingPageTemplate,
  type LandingSection,
  type LiveProductRecord,
} from "@/lib/landingPages";
import { toast } from "sonner";

interface LandingPageRendererProps {
  landingPageId?: string;
  title: string;
  template: LandingPageTemplate;
  sections: LandingSection[];
  product: LiveProductRecord | null;
  pixelIdOverride?: string | null;
  previewMode?: boolean;
  viewportMode?: "desktop" | "mobile";
}

const LandingPageRenderer = ({
  landingPageId,
  title,
  template,
  sections,
  product,
  pixelIdOverride,
  previewMode = false,
  viewportMode = "desktop",
}: LandingPageRendererProps) => {
  const navigate = useNavigate();
  const enabledSections = useMemo(() => sections.filter((s) => s.enabled), [sections]);

  const [selectedColor, setSelectedColor] = useState<string | undefined>(product?.color_variants?.[0]?.name);
  const [selectedSize, setSelectedSize] = useState<string | undefined>(product?.sizes?.[0]);
  const [quantity, setQuantity] = useState(1);
  const [activeImage, setActiveImage] = useState<string>(product?.images?.[0] || "");
  const [openFaq, setOpenFaq] = useState<string | null>(null);

  const [shippingRates, setShippingRates] = useState({ inside_dhaka: 70, outside_dhaka: 130 });
  const [freeDelivery, setFreeDelivery] = useState({ enabled: false, min_amount: 3000 });
  const [form, setForm] = useState({
    name: "",
    phone: "",
    address: "",
    area: "inside_dhaka" as "inside_dhaka" | "outside_dhaka",
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSelectedColor(product?.color_variants?.[0]?.name);
    setSelectedSize(product?.sizes?.[0]);
    setActiveImage(product?.images?.[0] || "");
  }, [product?.id]);

  useEffect(() => {
    api<Record<string, unknown>>("/api/settings?keys=shipping_rates,free_delivery")
      .then((res) => {
        if (res.shipping_rates && typeof res.shipping_rates === "object") {
          setShippingRates((prev) => ({ ...prev, ...(res.shipping_rates as Partial<typeof prev>) }));
        }
        if (res.free_delivery && typeof res.free_delivery === "object") {
          setFreeDelivery((prev) => ({ ...prev, ...(res.free_delivery as Partial<typeof prev>) }));
        }
      })
      .catch(() => {});
  }, []);

  const unitPrice = product ? Number(product.price || 0) : 0;
  const comparePrice = product?.compare_price ? Number(product.compare_price) : null;
  const discountPct = comparePrice && comparePrice > unitPrice ? Math.round(((comparePrice - unitPrice) / comparePrice) * 100) : 0;
  const subtotal = unitPrice * quantity;
  const isFreeDelivery = freeDelivery.enabled && subtotal >= Number(freeDelivery.min_amount || 0);
  const deliveryCharge = isFreeDelivery ? 0 : form.area === "outside_dhaka" ? shippingRates.outside_dhaka : shippingRates.inside_dhaka;
  const grandTotal = subtotal + deliveryCharge;

  const isMobilePreview = previewMode && viewportMode === "mobile";
  const maxWidthClass = isMobilePreview ? "max-w-[400px]" : template === "minimal_showcase" ? "max-w-4xl" : "max-w-5xl";

  const scrollToOrderForm = () => {
    const el = document.getElementById("lp-order-form");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      if (!previewMode && landingPageId && product) {
        trackEvent("initiate_checkout", {
          landingPageId,
          productId: product.id,
          contentName: product.name,
          value: subtotal,
          numItems: quantity,
          pixelIdOverride,
        });
      }
    }
  };

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      toast.info("Preview mode: live orders submit directly to Order Management.");
      return;
    }
    if (!product) {
      toast.error("This product is currently unavailable.");
      return;
    }
    if (!product.in_stock) {
      toast.error("Sorry, this product is currently out of stock.");
      return;
    }
    if (!form.name.trim() || !form.phone.trim() || !form.address.trim()) {
      toast.error("Please enter your name, phone number, and delivery address.");
      return;
    }

    setSubmitting(true);
    trackEvent("add_payment_info", {
      landingPageId,
      productId: product.id,
      contentName: product.name,
      value: grandTotal,
      numItems: quantity,
      pixelIdOverride,
    });
    const attribution = buildOrderAttribution({ landingPageId: landingPageId || null });

    try {
      const order = await api<{ order_number: string }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          phone: form.phone.trim(),
          email: null,
          address: form.address.trim(),
          city: form.area === "outside_dhaka" ? "Outside Dhaka" : "Dhaka",
          area: form.area,
          notes: form.notes.trim(),
          ...attribution,
          items: [
            {
              id: product.id,
              product_id: product.id,
              name: product.name,
              slug: product.slug,
              price: unitPrice,
              quantity,
              image: activeImage || product.images?.[0] || null,
              color: selectedColor || null,
              size: selectedSize || null,
            },
          ],
        }),
      });
      navigate(`/order-success?order=${encodeURIComponent(order.order_number)}`, { state: { order } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not place order. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const renderSection = (section: LandingSection) => {
    switch (section.type) {
      case "hero": {
        const heroImg =
          (isSafeMediaUrl(section.image_url) ? section.image_url : "") ||
          product?.images?.[0] ||
          "";
        if (template === "bold_campaign") {
          return (
            <section
              key={section.id}
              className="relative overflow-hidden rounded-2xl bg-primary text-primary-foreground shadow-lg"
            >
              {heroImg && (
                <img
                  src={heroImg}
                  alt={section.title || title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-25 mix-blend-luminosity"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-br from-primary via-primary/90 to-black/70" />
              <div className="relative z-10 px-6 py-10 sm:px-10 sm:py-14 flex flex-col items-start gap-4 max-w-2xl">
                {section.badge && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 backdrop-blur-sm px-3 py-1 text-xs font-semibold tracking-wide text-white border border-white/25">
                    <Sparkles className="h-3.5 w-3.5" /> {section.badge}
                  </span>
                )}
                <h1 className="font-display font-extrabold text-2xl sm:text-4xl leading-tight tracking-tight text-white">
                  {section.title || product?.name || title}
                </h1>
                {section.subtitle && (
                  <p className="text-sm sm:text-base text-white/90 leading-relaxed">{section.subtitle}</p>
                )}
                {product && (
                  <div className="flex items-baseline gap-3 pt-1">
                    <span className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                      ৳{unitPrice.toLocaleString()}
                    </span>
                    {comparePrice && comparePrice > unitPrice && (
                      <span className="text-sm text-white/70 line-through tabular-nums">
                        ৳{comparePrice.toLocaleString()}
                      </span>
                    )}
                    {discountPct > 0 && (
                      <span className="rounded-md bg-white text-primary text-xs font-bold px-2 py-0.5">
                        Save {discountPct}%
                      </span>
                    )}
                  </div>
                )}
                <Button
                  size="lg"
                  onClick={scrollToOrderForm}
                  className="mt-2 bg-white text-primary hover:bg-white/90 font-bold shadow-md gap-2"
                >
                  <ShoppingBag className="h-4 w-4" />
                  {section.button_text || "Order Now"}
                </Button>
              </div>
            </section>
          );
        }

        if (template === "minimal_showcase") {
          return (
            <section
              key={section.id}
              className="rounded-2xl border border-border/80 bg-card/90 backdrop-blur-sm overflow-hidden"
            >
              <div className={`grid gap-6 items-center ${isMobilePreview ? "grid-cols-1 p-5" : "grid-cols-1 md:grid-cols-2 p-6 sm:p-10"}`}>
                <div className="space-y-4">
                  {section.badge && (
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{section.badge}</span>
                  )}
                  <h1 className="font-display font-bold text-2xl sm:text-4xl text-foreground leading-tight">
                    {section.title || product?.name || title}
                  </h1>
                  {section.subtitle && (
                    <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">{section.subtitle}</p>
                  )}
                  {product && (
                    <div className="flex items-baseline gap-3">
                      <span className="text-2xl font-bold text-primary tabular-nums">৳{unitPrice.toLocaleString()}</span>
                      {comparePrice && comparePrice > unitPrice && (
                        <span className="text-sm text-muted-foreground line-through tabular-nums">
                          ৳{comparePrice.toLocaleString()}
                        </span>
                      )}
                    </div>
                  )}
                  <Button onClick={scrollToOrderForm} size="lg" className="gap-2">
                    <ShoppingBag className="h-4 w-4" />
                    {section.button_text || "Order Now"}
                  </Button>
                </div>
                {heroImg && (
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-muted border border-border/60">
                    <img
                      src={heroImg}
                      alt={section.title || title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>
            </section>
          );
        }

        // direct_conversion template (default)
        return (
          <section key={section.id} className="relative overflow-hidden rounded-2xl border border-primary/15 bg-card shadow-sm">
            <div className={`grid items-stretch ${isMobilePreview ? "grid-cols-1" : "grid-cols-1 md:grid-cols-12"}`}>
              <div className={`${isMobilePreview ? "" : "md:col-span-6"} p-6 sm:p-9 flex flex-col justify-center gap-3.5 bg-gradient-to-br from-primary/[0.06] via-transparent to-transparent`}>
                {section.badge && (
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary/10 text-primary px-3 py-1 text-xs font-semibold">
                    <Tag className="h-3.5 w-3.5" /> {section.badge}
                  </span>
                )}
                <h1 className="font-display font-extrabold text-2xl sm:text-3xl lg:text-4xl text-foreground leading-tight">
                  {section.title || product?.name || title}
                </h1>
                {section.subtitle && (
                  <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">{section.subtitle}</p>
                )}
                {product && (
                  <div className="flex flex-wrap items-baseline gap-2.5 pt-1">
                    <span className="text-2xl sm:text-3xl font-extrabold text-primary tabular-nums">
                      ৳{unitPrice.toLocaleString()}
                    </span>
                    {comparePrice && comparePrice > unitPrice && (
                      <span className="text-sm text-muted-foreground line-through tabular-nums">
                        ৳{comparePrice.toLocaleString()}
                      </span>
                    )}
                    {discountPct > 0 && (
                      <span className="rounded-md bg-primary/10 text-primary text-xs font-bold px-2 py-0.5">
                        -{discountPct}% OFF
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button size="lg" onClick={scrollToOrderForm} className="gap-2 font-semibold shadow-sm">
                    <ShoppingBag className="h-4 w-4" />
                    {section.button_text || "Order Now"}
                  </Button>
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Truck className="h-4 w-4 text-primary" /> Fast nationwide delivery
                  </span>
                </div>
              </div>
              {heroImg && (
                <div className={`${isMobilePreview ? "aspect-[4/3]" : "md:col-span-6 min-h-[260px]"} relative bg-muted overflow-hidden`}>
                  <img
                    src={heroImg}
                    alt={section.title || title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
            </div>
          </section>
        );
      }

      case "offer":
        return (
          <section
            key={section.id}
            className="rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              {section.highlight_text && (
                <span className="text-xs font-bold uppercase tracking-wider text-primary">{section.highlight_text}</span>
              )}
              <h2 className="font-display font-bold text-lg sm:text-xl text-foreground">{section.title}</h2>
              {section.subtitle && <p className="text-sm text-muted-foreground">{section.subtitle}</p>}
            </div>
            <Button onClick={scrollToOrderForm} className="shrink-0">
              {section.button_text || "Claim Offer"}
            </Button>
          </section>
        );

      case "product_info":
        if (!product) {
          return (
            <section key={section.id} className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Select a product in the builder to preview live product details and pricing.
            </section>
          );
        }
        return (
          <section key={section.id} className="rounded-2xl border border-border bg-card p-5 sm:p-7 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                {section.title && (
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">{section.title}</p>
                )}
                <h2 className="font-display font-bold text-xl sm:text-2xl text-foreground">{product.name}</h2>
                {product.sku && <p className="text-xs text-muted-foreground mt-0.5">SKU: {product.sku}</p>}
              </div>
              <div className="text-right">
                <p className="text-2xl font-extrabold text-primary tabular-nums">৳{unitPrice.toLocaleString()}</p>
                {comparePrice && comparePrice > unitPrice && (
                  <p className="text-xs text-muted-foreground line-through tabular-nums">৳{comparePrice.toLocaleString()}</p>
                )}
                <p className={`text-xs font-semibold mt-1 ${product.in_stock ? "text-emerald-600" : "text-destructive"}`}>
                  {product.in_stock ? "In Stock" : "Out of Stock"}
                </p>
              </div>
            </div>
            {(product.short_description || product.description) && (
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                {product.short_description || product.description}
              </p>
            )}
            <div className="flex flex-wrap gap-4 pt-2 border-t border-border/70 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><Truck className="h-4 w-4 text-primary" /> Inside Dhaka ৳{shippingRates.inside_dhaka}</span>
              <span className="inline-flex items-center gap-1.5"><Truck className="h-4 w-4 text-primary" /> Outside Dhaka ৳{shippingRates.outside_dhaka}</span>
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-primary" /> Direct order confirmation</span>
            </div>
          </section>
        );

      case "gallery": {
        const images = (product?.images || []).filter((u) => isSafeMediaUrl(u));
        if (images.length === 0) return null;
        const shown = activeImage && images.includes(activeImage) ? activeImage : images[0];
        return (
          <section key={section.id} className="rounded-2xl border border-border bg-card p-5 sm:p-7 space-y-4">
            {section.title && <h2 className="font-display font-bold text-lg sm:text-xl text-foreground">{section.title}</h2>}
            <div className="aspect-[16/10] sm:aspect-[16/9] w-full rounded-xl overflow-hidden bg-muted border border-border/70">
              <img src={shown} alt={product?.name || title} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
            </div>
            {images.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {images.map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setActiveImage(img)}
                    className={`h-16 w-16 shrink-0 rounded-lg overflow-hidden border-2 transition-all ${
                      shown === img ? "border-primary" : "border-transparent opacity-70 hover:opacity-100"
                    }`}
                  >
                    <img src={img} alt={`View ${i + 1}`} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      }

      case "features": {
        const items = section.items || [];
        const specs = Object.entries(product?.specifications || {});
        if (items.length === 0 && specs.length === 0) return null;
        return (
          <section key={section.id} className="rounded-2xl border border-border bg-card p-5 sm:p-7 space-y-5">
            {section.title && <h2 className="font-display font-bold text-lg sm:text-xl text-foreground">{section.title}</h2>}
            {items.length > 0 && (
              <div className={`grid gap-3.5 ${isMobilePreview ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-3"}`}>
                {items.map((item, idx) => (
                  <div key={idx} className="rounded-xl border border-border/80 bg-background/60 p-4 space-y-1.5">
                    <div className="h-7 w-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                      <Check className="h-4 w-4" />
                    </div>
                    <h3 className="font-semibold text-sm text-foreground">{item.title}</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">{item.description}</p>
                  </div>
                ))}
              </div>
            )}
            {specs.length > 0 && (
              <div className="border border-border rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <tbody>
                    {specs.map(([k, v], i) => (
                      <tr key={k} className={i % 2 === 0 ? "bg-muted/35" : "bg-card"}>
                        <td className="px-4 py-2.5 font-medium text-foreground w-2/5">{k}</td>
                        <td className="px-4 py-2.5 text-muted-foreground">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      }

      case "testimonials": {
        const list = section.testimonials || [];
        if (list.length === 0) return null;
        return (
          <section key={section.id} className="rounded-2xl border border-border bg-card p-5 sm:p-7 space-y-4">
            {section.title && <h2 className="font-display font-bold text-lg sm:text-xl text-foreground">{section.title}</h2>}
            <div className={`grid gap-4 ${isMobilePreview ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"}`}>
              {list.map((t, idx) => (
                <div key={idx} className="rounded-xl border border-border/80 bg-background/60 p-4 space-y-2">
                  <div className="flex items-center gap-0.5 text-amber-500">
                    {Array.from({ length: Math.min(5, Math.max(1, t.rating || 5)) }).map((_, s) => (
                      <Star key={s} className="h-3.5 w-3.5 fill-current" />
                    ))}
                  </div>
                  <p className="text-sm text-foreground leading-relaxed">“{t.comment}”</p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {t.name}
                    {t.location ? ` · ${t.location}` : ""}
                  </p>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case "faq": {
        const faqs = section.faqs || [];
        if (faqs.length === 0) return null;
        return (
          <section key={section.id} className="rounded-2xl border border-border bg-card p-5 sm:p-7 space-y-3">
            {section.title && <h2 className="font-display font-bold text-lg sm:text-xl text-foreground mb-2">{section.title}</h2>}
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {faqs.map((faq, idx) => {
                const key = `${section.id}-${idx}`;
                const isOpen = openFaq === key;
                return (
                  <div key={key} className="bg-card">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : key)}
                      className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 text-sm font-medium text-foreground hover:bg-muted/40 transition-colors"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-3.5 text-sm text-muted-foreground leading-relaxed">{faq.answer}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      }

      case "cta":
        return (
          <section
            key={section.id}
            className="rounded-2xl bg-primary text-primary-foreground px-6 py-7 text-center space-y-3 shadow-md"
          >
            {section.title && <h2 className="font-display font-bold text-xl sm:text-2xl">{section.title}</h2>}
            {section.subtitle && <p className="text-sm text-primary-foreground/85 max-w-xl mx-auto">{section.subtitle}</p>}
            <Button
              size="lg"
              onClick={scrollToOrderForm}
              className="bg-white text-primary hover:bg-white/90 font-bold"
            >
              {section.button_text || "Order Now"}
            </Button>
          </section>
        );

      case "custom_content": {
        const img = isSafeMediaUrl(section.image_url) ? section.image_url : "";
        return (
          <section key={section.id} className="rounded-2xl border border-border bg-card p-5 sm:p-7 space-y-4">
            <div className={`grid gap-6 items-center ${img && !isMobilePreview ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
              <div className="space-y-2.5">
                {section.title && <h2 className="font-display font-bold text-lg sm:text-xl text-foreground">{section.title}</h2>}
                {section.body && <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{section.body}</p>}
              </div>
              {img && (
                <div className="rounded-xl overflow-hidden border border-border bg-muted aspect-[4/3]">
                  <img src={img} alt={section.title || "Highlight"} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                </div>
              )}
            </div>
          </section>
        );
      }

      case "order_form":
        return (
          <section
            key={section.id}
            id="lp-order-form"
            className="rounded-2xl border-2 border-primary/25 bg-card p-5 sm:p-7 shadow-sm scroll-mt-6"
          >
            <div className="mb-5">
              <h2 className="font-display font-bold text-xl sm:text-2xl text-foreground">
                {section.title || "Complete Your Order"}
              </h2>
              {section.subtitle && <p className="text-sm text-muted-foreground mt-1">{section.subtitle}</p>}
            </div>

            <form onSubmit={handleOrderSubmit} className={`grid gap-6 ${isMobilePreview ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-12"}`}>
              {/* Left: Product Summary & Variant/Qty */}
              <div className={`${isMobilePreview ? "" : "lg:col-span-5"} space-y-4`}>
                {product ? (
                  <div className="rounded-xl border border-border bg-muted/25 p-4 space-y-3">
                    <div className="flex gap-3">
                      {product.images?.[0] && (
                        <img
                          src={activeImage || product.images[0]}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="h-16 w-16 rounded-lg object-cover border border-border shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-sm text-foreground line-clamp-2">{product.name}</p>
                        <p className="text-sm font-bold text-primary mt-0.5 tabular-nums">৳{unitPrice.toLocaleString()}</p>
                      </div>
                    </div>

                    {product.color_variants?.length > 0 && (
                      <div className="space-y-1.5">
                        <Label className="text-xs text-muted-foreground">Color</Label>
                        <div className="flex flex-wrap gap-2">
                          {product.color_variants.map((c) => (
                            <button
                              key={c.name}
                              type="button"
                              onClick={() => {
                                setSelectedColor(c.name);
                                if (c.image) setActiveImage(c.image);
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
                                selectedColor === c.name
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "border-border bg-card text-foreground"
                              }`}
                            >
                              <span className="h-3 w-3 rounded-full border border-border" style={{ backgroundColor: c.hex }} />
                              {c.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {product.sizes?.length > 0 && (
                      <div className="space-y-1.5">
                        <Label className="text-xs text-muted-foreground">Size</Label>
                        <div className="flex flex-wrap gap-2">
                          {product.sizes.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setSelectedSize(s)}
                              className={`rounded-lg border px-3 py-1 text-xs font-medium transition-all ${
                                selectedSize === s
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card text-foreground"
                              }`}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-border/70">
                      <span className="text-xs font-medium text-muted-foreground">Quantity</span>
                      <div className="inline-flex items-center rounded-lg border border-border bg-card">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          className="h-8 w-8 flex items-center justify-center hover:bg-muted rounded-l-lg"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-9 text-center text-sm font-semibold tabular-nums">{quantity}</span>
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                          className="h-8 w-8 flex items-center justify-center hover:bg-muted rounded-r-lg"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-border/70 text-sm tabular-nums">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Subtotal</span>
                        <span>৳{subtotal.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-muted-foreground">
                        <span>Delivery ({form.area === "outside_dhaka" ? "Outside Dhaka" : "Inside Dhaka"})</span>
                        <span>{isFreeDelivery ? "Free" : `৳${deliveryCharge.toLocaleString()}`}</span>
                      </div>
                      <div className="flex justify-between font-bold text-base pt-2 border-t border-border">
                        <span>Total</span>
                        <span className="text-primary">৳{grandTotal.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Product details unavailable.</p>
                )}
              </div>

              {/* Right: Customer Information Form (compact, NO email field, exact order) */}
              <div className={`${isMobilePreview ? "" : "lg:col-span-7"} space-y-2.5`}>
                <div>
                  <Label htmlFor="lp-name" className="text-xs font-medium">Customer Name *</Label>
                  <Input
                    id="lp-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Your full name"
                    className="mt-1 h-9"
                  />
                </div>
                <div>
                  <Label htmlFor="lp-phone" className="text-xs font-medium">Phone Number *</Label>
                  <Input
                    id="lp-phone"
                    type="tel"
                    required
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="01XXXXXXXXX"
                    className="mt-1 h-9"
                  />
                </div>
                <div>
                  <Label htmlFor="lp-address" className="text-xs font-medium">Customer Address *</Label>
                  <Input
                    id="lp-address"
                    required
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="House, road, area, district"
                    className="mt-1 h-9"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium">Delivery Zone *</Label>
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, area: "inside_dhaka" })}
                      className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-all ${
                        form.area === "inside_dhaka"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      Inside Dhaka (৳{shippingRates.inside_dhaka})
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, area: "outside_dhaka" })}
                      className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-all ${
                        form.area === "outside_dhaka"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      Outside Dhaka (৳{shippingRates.outside_dhaka})
                    </button>
                  </div>
                </div>
                <div>
                  <Label htmlFor="lp-notes" className="text-xs font-medium">Order Note (optional)</Label>
                  <Textarea
                    id="lp-notes"
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Delivery instructions if any"
                    className="mt-1 min-h-[48px] py-1.5 text-sm"
                  />
                </div>
                <Button
                  type="submit"
                  size="lg"
                  disabled={submitting || (product ? !product.in_stock : false)}
                  className="w-full font-bold text-sm mt-2 h-11"
                >
                  {submitting
                    ? "Placing Order..."
                    : product && !product.in_stock
                    ? "Currently Out of Stock"
                    : `${section.button_text || "Place Order"} — ৳${grandTotal.toLocaleString()}`}
                </Button>
              </div>
            </form>
          </section>
        );
    }
  };

  return (
    <div className="min-h-full bg-gradient-to-br from-primary/[0.04] via-background to-primary/[0.06] text-foreground pb-20 sm:pb-12">
      {/* Compact Branded Header */}
      <header className="border-b border-border/70 bg-card/85 backdrop-blur-md sticky top-0 z-30">
        <div className={`mx-auto px-4 py-3 flex items-center justify-between ${maxWidthClass}`}>
          <BrandMark size="sm" showTagline />
          <Button size="sm" onClick={scrollToOrderForm} className="gap-1.5 h-8 text-xs font-semibold">
            <ShoppingBag className="h-3.5 w-3.5" /> Order Now
          </Button>
        </div>
      </header>

      <main className={`mx-auto px-4 py-6 sm:py-8 space-y-6 ${maxWidthClass}`}>
        {enabledSections.map((sec) => renderSection(sec))}
      </main>

      <footer className={`mx-auto px-4 pt-6 pb-4 text-center text-xs text-muted-foreground border-t border-border/60 ${maxWidthClass}`}>
        <div className="flex justify-center mb-2">
          <BrandMark size="sm" showTagline={false} />
        </div>
        <p>© {new Date().getFullYear()} Prime Cart. All rights reserved.</p>
      </footer>

      {/* Sticky Mobile CTA */}
      {!previewMode && (
        <div className="fixed bottom-0 inset-x-0 z-30 sm:hidden border-t border-border bg-card/95 backdrop-blur-md px-4 py-2.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-muted-foreground leading-none">Total Price</p>
            <p className="text-base font-extrabold text-primary tabular-nums">৳{grandTotal.toLocaleString()}</p>
          </div>
          <Button onClick={scrollToOrderForm} className="flex-1 max-w-[200px] font-bold h-10">
            Order Now
          </Button>
        </div>
      )}
    </div>
  );
};

export default LandingPageRenderer;
