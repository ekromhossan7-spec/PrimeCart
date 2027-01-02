import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Plus,
  Trash2,
  Palette,
  ShieldCheck,
  ArrowUp,
  ArrowDown,
  Search,
  Check,
  Flame,
  Image as ImageIcon,
  Type,
  Upload,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SingleImageUpload from "@/components/admin/SingleImageUpload";
import { api, uploadImage } from "@/lib/api";
import { toast } from "sonner";

interface SliderItem {
  id: string;
  image_url: string;
  link_url: string | null;
  sort_order: number;
  active: boolean;
}

interface CatalogProduct {
  id: string;
  name: string;
  slug: string;
  price: number;
  compare_price?: number | null;
  images?: string[] | null;
  in_stock?: boolean | null;
}

const DEFAULT_HERO = {
  enabled: true,
  autoplay: true,
  autoplay_interval_ms: 5000,
  show_arrows: true,
  show_indicators: true,
  right_mode: "text" as "text" | "image",
  right_image_url: "",
  right_image_link: "/shop",
  right_image_alt: "Featured promotion",
  show_text: true,
  show_badge: true,
  show_tags: true,
  show_subtitle: true,
  show_button: true,
  show_secondary_button: true,
  badge: "Prime Cart Official Delivery",
  tags: "Fast Delivery, Original Gadgets, Live Tracking",
  title: "Curated gadgets built for everyday clarity",
  subtitle: "Explore smart audio, wearables, chargers, and desk essentials with direct ordering and live delivery tracking.",
  button_text: "Shop Collection",
  button_link: "/shop",
  secondary_button_text: "Track Order",
  secondary_button_link: "/track-order",
};

const AdminPages = () => {
  const [hero, setHero] = useState(DEFAULT_HERO);
  const [guarantee, setGuarantee] = useState({
    active: true,
    title: "100% Money Back Guarantee",
    description:
      "If you're not completely satisfied with your purchase, return it within 7 days for a full refund. No questions asked.",
  });
  const [announcements, setAnnouncements] = useState("");
  const [sliders, setSliders] = useState<SliderItem[]>([]);
  const [newSlider, setNewSlider] = useState({ image_url: "", link_url: "/shop" });
  const [replacingSliderId, setReplacingSliderId] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<SliderItem | null>(null);

  const [topSelling, setTopSelling] = useState<{
    enabled: boolean;
    title: string;
    subtitle: string;
    mode: "manual" | "auto" | "hybrid";
    period: "7d" | "30d" | "all";
    auto_limit: number;
    product_ids: string[];
  }>({
    enabled: true,
    title: "Top Selling Products",
    subtitle: "Most popular picks based on verified customer orders",
    mode: "hybrid",
    period: "30d",
    auto_limit: 8,
    product_ids: [],
  });
  const [autoRankingPreview, setAutoRankingPreview] = useState<
    Array<{ rank: number; units_sold: number; order_count: number; product: CatalogProduct }>
  >([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [productQuery, setProductQuery] = useState("");

  const [about, setAbout] = useState({ title: "About Prime Cart", subtitle: "", body: "" });
  const [contact, setContact] = useState({
    title: "Contact Us",
    subtitle: "",
    phone: "",
    email: "",
    address: "",
    hours: "",
  });

  const loadAll = async () => {
    const [settings, sl, prods] = await Promise.all([
      api<Record<string, any>>(
        "/api/settings?keys=hero_settings,guarantee_banner_settings,top_selling_settings,top_bar_announcements,about_page_settings,contact_page_settings"
      ).catch(() => ({} as Record<string, any>)),
      api<SliderItem[]>("/api/admin/sliders").catch(() => []),
      api<CatalogProduct[]>("/api/products?limit=200").catch(() => []),
    ]);

    if (settings.hero_settings && typeof settings.hero_settings === "object") {
      const hs = settings.hero_settings;
      setHero((p) => ({
        ...p,
        enabled: hs.enabled !== false,
        autoplay: hs.autoplay !== false,
        autoplay_interval_ms:
          Number.isFinite(Number(hs.autoplay_interval_ms)) && Number(hs.autoplay_interval_ms) >= 2000
            ? Number(hs.autoplay_interval_ms)
            : p.autoplay_interval_ms,
        show_arrows: hs.show_arrows !== false,
        show_indicators: hs.show_indicators !== false,
        right_mode: hs.right_mode === "image" ? "image" : "text",
        right_image_url: typeof hs.right_image_url === "string" ? hs.right_image_url : "",
        right_image_link: typeof hs.right_image_link === "string" ? hs.right_image_link : "/shop",
        right_image_alt: typeof hs.right_image_alt === "string" ? hs.right_image_alt : "Featured promotion",
        show_text: hs.show_text !== false,
        show_badge: hs.show_badge !== false,
        show_tags: hs.show_tags !== false,
        show_subtitle: hs.show_subtitle !== false,
        show_button: hs.show_button !== false,
        show_secondary_button: hs.show_secondary_button !== false,
        badge: hs.badge ?? p.badge,
        title: hs.title ?? p.title,
        subtitle: hs.subtitle ?? p.subtitle,
        button_text: hs.button_text ?? p.button_text,
        button_link: hs.button_link ?? p.button_link,
        secondary_button_text: hs.secondary_button_text ?? p.secondary_button_text,
        secondary_button_link: hs.secondary_button_link ?? p.secondary_button_link,
        tags: Array.isArray(hs.tags) ? hs.tags.join(", ") : String(hs.tags ?? p.tags),
      }));
    }

    if (settings.guarantee_banner_settings && typeof settings.guarantee_banner_settings === "object") {
      const gb = settings.guarantee_banner_settings;
      setGuarantee((p) => ({
        active: gb.active !== false,
        title: gb.title ?? p.title,
        description: gb.description ?? p.description,
      }));
    }

    if (settings.top_selling_settings && typeof settings.top_selling_settings === "object") {
      const ts = settings.top_selling_settings;
      setTopSelling((p) => ({
        enabled: ts.enabled !== false,
        title: typeof ts.title === "string" ? ts.title : p.title,
        subtitle: typeof ts.subtitle === "string" ? ts.subtitle : p.subtitle,
        mode:
          ts.mode === "manual" || ts.mode === "auto" || ts.mode === "hybrid"
            ? ts.mode
            : "hybrid",
        period: ts.period === "7d" || ts.period === "30d" || ts.period === "all" ? ts.period : "30d",
        auto_limit: Math.min(Math.max(Math.round(Number(ts.auto_limit) || 8), 1), 24),
        product_ids: Array.isArray(ts.product_ids) ? ts.product_ids.map((id: unknown) => String(id)).filter(Boolean) : [],
      }));
    }

    if (Array.isArray(settings.top_bar_announcements)) {
      setAnnouncements(settings.top_bar_announcements.join("\n"));
    }
    if (settings.about_page_settings) setAbout((p) => ({ ...p, ...settings.about_page_settings }));
    if (settings.contact_page_settings) setContact((p) => ({ ...p, ...settings.contact_page_settings }));
    setSliders(Array.isArray(sl) ? [...sl].sort((a, b) => a.sort_order - b.sort_order) : []);
    setCatalog(Array.isArray(prods) ? prods : []);
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    api<{
      items?: Array<{ rank: number; units_sold: number; order_count: number; product: CatalogProduct }>;
    }>(
      `/api/products/top-selling-ranking?period=${topSelling.period}&limit=${topSelling.auto_limit}`
    )
      .then((res) => setAutoRankingPreview(Array.isArray(res?.items) ? res.items : []))
      .catch(() => setAutoRankingPreview([]));
  }, [topSelling.period, topSelling.auto_limit]);

  const saveKey = async (key: string, value: unknown) => {
    try {
      await api(`/api/admin/settings/${key}`, { method: "PUT", body: JSON.stringify({ value }) });
      toast.success("Saved successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save changes");
    }
  };

  const addSlider = async () => {
    if (!newSlider.image_url) {
      toast.error("Please upload or paste a slide image URL first.");
      return;
    }
    try {
      await api("/api/admin/sliders", {
        method: "POST",
        body: JSON.stringify({
          image_url: newSlider.image_url,
          link_url: newSlider.link_url || "/shop",
          sort_order: sliders.length,
          active: true,
        }),
      });
      setNewSlider({ image_url: "", link_url: "/shop" });
      toast.success("Carousel slide added");
      loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add slider");
    }
  };

  const updateSlider = async (slider: SliderItem, patch: Partial<SliderItem>, message?: string) => {
    const updated = { ...slider, ...patch };
    try {
      await api(`/api/admin/sliders/${slider.id}`, {
        method: "PUT",
        body: JSON.stringify({
          image_url: updated.image_url,
          link_url: updated.link_url || null,
          sort_order: updated.sort_order,
          active: updated.active,
        }),
      });
      setSliders((prev) => prev.map((s) => (s.id === slider.id ? updated : s)));
      if (message) toast.success(message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update slider");
    }
  };

  const moveSlider = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sliders.length) return;
    const next = [...sliders];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    const reindexed = next.map((s, idx) => ({ ...s, sort_order: idx }));
    setSliders(reindexed);
    try {
      await Promise.all(
        reindexed.map((s) =>
          api(`/api/admin/sliders/${s.id}`, {
            method: "PUT",
            body: JSON.stringify({
              image_url: s.image_url,
              link_url: s.link_url || null,
              sort_order: s.sort_order,
              active: s.active,
            }),
          })
        )
      );
      toast.success("Slide order updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reorder slides");
      loadAll();
    }
  };

  const triggerReplaceSlider = (slider: SliderItem) => {
    replaceTargetRef.current = slider;
    replaceInputRef.current?.click();
  };

  const handleReplaceSliderFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = replaceTargetRef.current;
    if (!file || !target) return;
    setReplacingSliderId(target.id);
    try {
      const url = await uploadImage(file);
      await updateSlider(target, { image_url: url }, "Slide image replaced");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to replace image");
    } finally {
      setReplacingSliderId(null);
      replaceTargetRef.current = null;
      if (replaceInputRef.current) replaceInputRef.current.value = "";
    }
  };

  const deleteSlider = async (id: string) => {
    try {
      await api(`/api/admin/sliders/${id}`, { method: "DELETE" });
      toast.success("Slider removed");
      loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove slider");
    }
  };

  const catalogById = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);

  const selectedTopProducts = useMemo(
    () =>
      topSelling.product_ids
        .map((id) => catalogById.get(id))
        .filter((p): p is CatalogProduct => Boolean(p)),
    [topSelling.product_ids, catalogById]
  );

  const filteredCatalog = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter((p) => p.name.toLowerCase().includes(q));
  }, [catalog, productQuery]);

  const toggleTopSellingProduct = (productId: string) => {
    setTopSelling((prev) => {
      const exists = prev.product_ids.includes(productId);
      return {
        ...prev,
        product_ids: exists
          ? prev.product_ids.filter((id) => id !== productId)
          : [...prev.product_ids, productId],
      };
    });
  };

  const moveTopSelling = (index: number, delta: -1 | 1) => {
    setTopSelling((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.product_ids.length) return prev;
      const next = [...prev.product_ids];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, product_ids: next };
    });
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display font-bold text-2xl">Pages Management</h1>
        <p className="text-sm text-muted-foreground">
          Customize the 70/30 Hero Section, carousel slides, Top Selling Products, About, and Contact pages.
        </p>
      </div>

      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleReplaceSliderFile}
      />

      <Tabs defaultValue="home" className="space-y-6">
        <TabsList>
          <TabsTrigger value="home">Home</TabsTrigger>
          <TabsTrigger value="about">About</TabsTrigger>
          <TabsTrigger value="contact">Contact</TabsTrigger>
        </TabsList>

        <TabsContent value="home" className="space-y-6">
          {/* 1. Hero Section 70/30 Split Settings */}
          <Card className="p-6 border-border space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-base">Hero Section (70/30 Split Layout)</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Left 70% displays your multi-image carousel; right 30% switches between Text Content Mode or Fixed Image Mode.
                </p>
              </div>
              <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs">
                <Link to="/admin/settings">
                  <Palette className="h-3.5 w-3.5 text-primary" /> Brand Color Settings
                </Link>
              </Button>
            </div>

            {/* Global Hero & Carousel Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl bg-muted/40 border border-border p-3.5">
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hero.enabled}
                  onChange={(e) => setHero({ ...hero, enabled: e.target.checked })}
                  className="h-4 w-4 accent-primary rounded cursor-pointer"
                />
                Enable Hero Section
              </label>
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hero.autoplay}
                  onChange={(e) => setHero({ ...hero, autoplay: e.target.checked })}
                  className="h-4 w-4 accent-primary rounded cursor-pointer"
                />
                Auto-slide carousel
              </label>
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hero.show_arrows}
                  onChange={(e) => setHero({ ...hero, show_arrows: e.target.checked })}
                  className="h-4 w-4 accent-primary rounded cursor-pointer"
                />
                Show nav arrows
              </label>
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hero.show_indicators}
                  onChange={(e) => setHero({ ...hero, show_indicators: e.target.checked })}
                  className="h-4 w-4 accent-primary rounded cursor-pointer"
                />
                Show dot indicators
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Label htmlFor="hero-interval" className="text-xs font-medium text-muted-foreground">
                Slide Interval:
              </Label>
              <select
                id="hero-interval"
                value={hero.autoplay_interval_ms}
                onChange={(e) => setHero({ ...hero, autoplay_interval_ms: Number(e.target.value) })}
                disabled={!hero.autoplay}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50"
              >
                <option value={3000}>3 seconds</option>
                <option value={4000}>4 seconds</option>
                <option value={5000}>5 seconds</option>
                <option value={6000}>6 seconds</option>
                <option value={8000}>8 seconds</option>
                <option value={10000}>10 seconds</option>
              </select>
            </div>

            {/* Right 30% Content Mode Switcher */}
            <div className="border-t border-border pt-4 space-y-4">
              <div>
                <Label className="text-sm font-semibold">Right 30% Section Mode</Label>
                <p className="text-xs text-muted-foreground">Only one mode is active at a time.</p>
              </div>
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <button
                  type="button"
                  onClick={() => setHero({ ...hero, right_mode: "text" })}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium transition-all ${
                    hero.right_mode === "text"
                      ? "border-primary bg-secondary text-primary shadow-2xs"
                      : "border-border bg-background text-muted-foreground hover:border-primary/40"
                  }`}
                >
                  <Type className="h-4 w-4" /> Text Content Mode
                </button>
                <button
                  type="button"
                  onClick={() => setHero({ ...hero, right_mode: "image" })}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium transition-all ${
                    hero.right_mode === "image"
                      ? "border-primary bg-secondary text-primary shadow-2xs"
                      : "border-border bg-background text-muted-foreground hover:border-primary/40"
                  }`}
                >
                  <ImageIcon className="h-4 w-4" /> Fixed Image Mode
                </button>
              </div>

              {hero.right_mode === "image" ? (
                <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                  <Label className="text-sm font-medium">Fixed Promotional Image (stays unchanged while left carousel slides)</Label>
                  <SingleImageUpload
                    image={hero.right_image_url}
                    onChange={(right_image_url) => setHero({ ...hero, right_image_url })}
                    buttonLabel="Upload Promo Image"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label>Destination Link URL</Label>
                      <Input
                        value={hero.right_image_link}
                        onChange={(e) => setHero({ ...hero, right_image_link: e.target.value })}
                        placeholder="/shop"
                      />
                    </div>
                    <div>
                      <Label>Image Alt Text</Label>
                      <Input
                        value={hero.right_image_alt}
                        onChange={(e) => setHero({ ...hero, right_image_alt: e.target.value })}
                        placeholder="Special Offer"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium">
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hero.show_text}
                        onChange={(e) => setHero({ ...hero, show_text: e.target.checked })}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Show Text Content
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hero.show_badge}
                        onChange={(e) => setHero({ ...hero, show_badge: e.target.checked })}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Badge
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hero.show_subtitle}
                        onChange={(e) => setHero({ ...hero, show_subtitle: e.target.checked })}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Subtitle
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hero.show_tags}
                        onChange={(e) => setHero({ ...hero, show_tags: e.target.checked })}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Highlights / Tags
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hero.show_button}
                        onChange={(e) => setHero({ ...hero, show_button: e.target.checked })}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Primary Button
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hero.show_secondary_button}
                        onChange={(e) => setHero({ ...hero, show_secondary_button: e.target.checked })}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Secondary Button
                    </label>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <Label>Headline / Title</Label>
                      <Input
                        value={hero.title}
                        onChange={(e) => setHero({ ...hero, title: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Subtitle / Promotional Description</Label>
                      <Textarea
                        value={hero.subtitle}
                        onChange={(e) => setHero({ ...hero, subtitle: e.target.value })}
                        rows={2}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label>Official Badge Text</Label>
                        <Input
                          value={hero.badge}
                          onChange={(e) => setHero({ ...hero, badge: e.target.value })}
                          placeholder="Prime Cart Official Delivery"
                        />
                      </div>
                      <div>
                        <Label>Highlights / Tags (comma-separated)</Label>
                        <Input
                          value={hero.tags}
                          onChange={(e) => setHero({ ...hero, tags: e.target.value })}
                          placeholder="Fast Delivery, Original Gadgets"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label>Primary Button Text</Label>
                        <Input
                          value={hero.button_text}
                          onChange={(e) => setHero({ ...hero, button_text: e.target.value })}
                        />
                      </div>
                      <div>
                        <Label>Primary Button Link</Label>
                        <Input
                          value={hero.button_link}
                          onChange={(e) => setHero({ ...hero, button_link: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label>Secondary Button Text</Label>
                        <Input
                          value={hero.secondary_button_text}
                          onChange={(e) => setHero({ ...hero, secondary_button_text: e.target.value })}
                        />
                      </div>
                      <div>
                        <Label>Secondary Button Link</Label>
                        <Input
                          value={hero.secondary_button_link}
                          onChange={(e) => setHero({ ...hero, secondary_button_link: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <Button
              onClick={() =>
                saveKey("hero_settings", {
                  ...hero,
                  tags: hero.tags
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            >
              Save Hero Settings
            </Button>
          </Card>

          {/* 2. Left 70% Carousel Image Manager */}
          <Card className="p-6 border-border space-y-4">
            <div>
              <h2 className="font-semibold text-base">Left 70% Hero Carousel Images</h2>
              <p className="text-xs text-muted-foreground">
                Upload multiple slides, reorder display order, replace images, toggle visibility, or remove slides.
              </p>
            </div>

            <div className="space-y-2.5">
              {sliders.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  No carousel slides yet. Upload your first banner below.
                </div>
              ) : (
                sliders.map((s, index) => (
                  <div
                    key={s.id}
                    className={`flex flex-wrap sm:flex-nowrap items-center gap-3 border rounded-xl p-2.5 bg-card ${
                      s.active ? "border-border" : "border-dashed border-border opacity-60"
                    }`}
                  >
                    <img
                      src={s.image_url}
                      alt={`Slide ${index + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-14 w-24 object-contain rounded-md bg-muted border border-border/50 shrink-0"
                    />
                    <div className="flex-1 min-w-[160px] space-y-1">
                      <Input
                        value={s.link_url || ""}
                        onChange={(e) =>
                          setSliders((prev) =>
                            prev.map((item) => (item.id === s.id ? { ...item, link_url: e.target.value } : item))
                          )
                        }
                        onBlur={() => updateSlider(s, { link_url: s.link_url || "/shop" })}
                        placeholder="Link URL (/shop)"
                        className="h-8 text-xs"
                      />
                      <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                        <span>Slide #{index + 1}</span>
                        <label className="flex items-center gap-1 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={s.active}
                            onChange={(e) =>
                              updateSlider(s, { active: e.target.checked }, e.target.checked ? "Slide enabled" : "Slide hidden")
                            }
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          Visible
                        </label>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        disabled={index === 0}
                        onClick={() => moveSlider(index, -1)}
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        disabled={index === sliders.length - 1}
                        onClick={() => moveSlider(index, 1)}
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 text-xs px-2.5"
                        disabled={replacingSliderId === s.id}
                        onClick={() => triggerReplaceSlider(s)}
                      >
                        <Upload className="h-3 w-3" />
                        {replacingSliderId === s.id ? "..." : "Replace"}
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        onClick={() => deleteSlider(s.id)}
                        title="Remove slide"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="border-t pt-4 space-y-3">
              <Label className="text-sm font-medium">Add New Carousel Slide</Label>
              <SingleImageUpload
                image={newSlider.image_url}
                onChange={(image_url) => setNewSlider({ ...newSlider, image_url })}
                buttonLabel="Upload Slide"
              />
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <Input
                  value={newSlider.link_url}
                  onChange={(e) => setNewSlider({ ...newSlider, link_url: e.target.value })}
                  placeholder="Link URL (/shop)"
                />
                <Button onClick={addSlider} className="gap-1.5 shrink-0">
                  <Plus className="h-4 w-4" /> Add Slider
                </Button>
              </div>
            </div>
          </Card>

          {/* 3. Top Selling Products Manager (Replaces Mid-Page Ad Banner) */}
          <Card className="p-6 border-border space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Flame className="h-5 w-5 text-primary shrink-0" />
                <div>
                  <h2 className="font-semibold text-base">Top Selling Products</h2>
                  <p className="text-xs text-muted-foreground">
                    Select and order existing products to display in the single-row Top Selling section (replaces the old mid-page ad banner).
                  </p>
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={topSelling.enabled}
                onChange={(e) => setTopSelling({ ...topSelling, enabled: e.target.checked })}
                className="h-4 w-4 accent-primary rounded cursor-pointer"
              />
              Show Top Selling Products section on homepage
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Section Title</Label>
                <Input
                  value={topSelling.title}
                  onChange={(e) => setTopSelling({ ...topSelling, title: e.target.value })}
                  placeholder="Top Selling Products"
                />
              </div>
              <div>
                <Label>Subtitle (optional)</Label>
                <Input
                  value={topSelling.subtitle}
                  onChange={(e) => setTopSelling({ ...topSelling, subtitle: e.target.value })}
                  placeholder="Customer favorites hand-picked from our catalog"
                />
              </div>
            </div>

            {/* Dual Selection Mode & Automatic Ranking Controls */}
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <Label className="text-xs font-semibold text-foreground">Selection Mode</Label>
                  <p className="text-xs text-muted-foreground">
                    Combine manual picks with automatic order-based rankings or choose one method.
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-background border border-border rounded-lg shrink-0">
                  {(
                    [
                      ["hybrid", "Combined"],
                      ["auto", "Automatic"],
                      ["manual", "Manual"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTopSelling({ ...topSelling, mode: m })}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        topSelling.mode === m
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {topSelling.mode !== "manual" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <Label className="text-xs">Ranking Period</Label>
                    <select
                      value={topSelling.period}
                      onChange={(e) =>
                        setTopSelling({
                          ...topSelling,
                          period: e.target.value === "7d" ? "7d" : e.target.value === "all" ? "all" : "30d",
                        })
                      }
                      className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground"
                    >
                      <option value="7d">Last 7 Days</option>
                      <option value="30d">Last 30 Days</option>
                      <option value="all">All Time</option>
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs">Auto-Ranked Products Limit</Label>
                    <Input
                      type="number"
                      min={1}
                      max={24}
                      value={topSelling.auto_limit}
                      onChange={(e) =>
                        setTopSelling({
                          ...topSelling,
                          auto_limit: Math.min(Math.max(Math.round(Number(e.target.value) || 8), 1), 24),
                        })
                      }
                      className="mt-1 h-9 text-xs tabular-nums"
                    />
                  </div>
                </div>
              )}

              {topSelling.mode !== "manual" && (
                <div className="space-y-2 pt-1">
                  <Label className="text-xs text-muted-foreground">
                    Live Order-Based Ranking Preview ({autoRankingPreview.length})
                  </Label>
                  {autoRankingPreview.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2">
                      No confirmed or delivered orders in this period yet. Products will rank here automatically as eligible orders are placed.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {autoRankingPreview.slice(0, 6).map((item) => (
                        <div
                          key={item.product.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate">
                              #{item.rank} {item.product.name}
                            </p>
                            <p className="text-[11px] text-muted-foreground tabular-nums">
                              {item.units_sold} sold · {item.order_count} order{item.order_count === 1 ? "" : "s"}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Selected ordered list */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Selected Products ({selectedTopProducts.length})
              </Label>
              {selectedTopProducts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No products selected yet. Choose products from the catalog list below.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedTopProducts.map((p, index) => (
                    <div
                      key={p.id}
                      className="flex items-center gap-3 rounded-xl border border-border bg-card p-2"
                    >
                      <div className="h-11 w-11 rounded-lg bg-muted overflow-hidden shrink-0">
                        {p.images?.[0] ? (
                          <img
                            src={p.images[0]}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{p.name}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          ৳{Number(p.price).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          disabled={index === 0}
                          onClick={() => moveTopSelling(index, -1)}
                          title="Move earlier"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          disabled={index === selectedTopProducts.length - 1}
                          onClick={() => moveTopSelling(index, 1)}
                          title="Move later"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          onClick={() => toggleTopSellingProduct(p.id)}
                          title="Remove from Top Selling"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Product browser */}
            <div className="border-t border-border pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Browse Existing Products ({catalog.length})
                </Label>
                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Search catalog..."
                    className="pl-8 h-8 text-xs"
                  />
                </div>
              </div>
              <div className="max-h-72 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
                {filteredCatalog.length === 0 ? (
                  <p className="text-xs text-muted-foreground col-span-full py-4 text-center">
                    No matching products found.
                  </p>
                ) : (
                  filteredCatalog.map((p) => {
                    const selected = topSelling.product_ids.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleTopSellingProduct(p.id)}
                        className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition-colors ${
                          selected
                            ? "border-primary bg-secondary/70"
                            : "border-border bg-background hover:border-primary/40"
                        }`}
                      >
                        <div className="h-10 w-10 rounded-lg bg-muted overflow-hidden shrink-0">
                          {p.images?.[0] ? (
                            <img
                              src={p.images[0]}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-foreground truncate">{p.name}</p>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            ৳{Number(p.price).toLocaleString()}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold shrink-0 ${
                            selected
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {selected ? (
                            <>
                              <Check className="h-3 w-3" /> Added
                            </>
                          ) : (
                            <>
                              <Plus className="h-3 w-3" /> Add
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <Button onClick={() => saveKey("top_selling_settings", topSelling)}>
              Save Top Selling Products
            </Button>
          </Card>

          {/* Top Bar Announcements */}
          <Card className="p-6 border-border space-y-4">
            <h2 className="font-semibold text-base">Top Bar Announcements</h2>
            <Textarea
              value={announcements}
              onChange={(e) => setAnnouncements(e.target.value)}
              rows={4}
              placeholder="One announcement per line..."
            />
            <Button
              onClick={() =>
                saveKey(
                  "top_bar_announcements",
                  announcements
                    .split("\n")
                    .map((s) => s.trim())
                    .filter(Boolean)
                )
              }
            >
              Save Announcements
            </Button>
          </Card>

          {/* Money-Back Guarantee Banner */}
          <Card className="p-6 border-border space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-base">100% Money-Back Guarantee Banner</h2>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={guarantee.active}
                onChange={(e) => setGuarantee({ ...guarantee, active: e.target.checked })}
                className="h-4 w-4 accent-primary rounded cursor-pointer"
              />
              Show Money-Back Guarantee banner on homepage
            </label>
            <div className="space-y-3">
              <div>
                <Label>Banner Title</Label>
                <Input
                  value={guarantee.title}
                  onChange={(e) => setGuarantee({ ...guarantee, title: e.target.value })}
                  placeholder="100% Money Back Guarantee"
                />
              </div>
              <div>
                <Label>Description</Label>
                <Textarea
                  value={guarantee.description}
                  onChange={(e) => setGuarantee({ ...guarantee, description: e.target.value })}
                  rows={3}
                  placeholder="If you're not completely satisfied with your purchase, return it within 7 days for a full refund. No questions asked."
                />
              </div>
            </div>
            <div className="rounded-xl bg-primary px-5 py-6 text-center text-primary-foreground">
              <ShieldCheck className="h-8 w-8 mx-auto opacity-80" strokeWidth={1.85} />
              <p className="font-display font-bold text-lg mt-2">
                {guarantee.title || "100% Money Back Guarantee"}
              </p>
              <p className="text-xs opacity-80 max-w-md mx-auto mt-1 leading-relaxed">
                {guarantee.description ||
                  "If you're not completely satisfied with your purchase, return it within 7 days for a full refund. No questions asked."}
              </p>
            </div>
            <Button onClick={() => saveKey("guarantee_banner_settings", guarantee)}>
              Save Guarantee Banner
            </Button>
          </Card>
        </TabsContent>

        <TabsContent value="about">
          <Card className="p-6 border-border space-y-4">
            <div><Label>Title</Label><Input value={about.title} onChange={(e) => setAbout({ ...about, title: e.target.value })} /></div>
            <div><Label>Subtitle</Label><Input value={about.subtitle} onChange={(e) => setAbout({ ...about, subtitle: e.target.value })} /></div>
            <div><Label>Content</Label><Textarea value={about.body} onChange={(e) => setAbout({ ...about, body: e.target.value })} rows={6} /></div>
            <Button onClick={() => saveKey("about_page_settings", about)}>Save About Page</Button>
          </Card>
        </TabsContent>

        <TabsContent value="contact">
          <Card className="p-6 border-border space-y-4">
            <div><Label>Title</Label><Input value={contact.title} onChange={(e) => setContact({ ...contact, title: e.target.value })} /></div>
            <div><Label>Subtitle</Label><Input value={contact.subtitle} onChange={(e) => setContact({ ...contact, subtitle: e.target.value })} /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Label>Phone</Label><Input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></div>
              <div><Label>Email</Label><Input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} /></div>
              <div><Label>Address</Label><Input value={contact.address} onChange={(e) => setContact({ ...contact, address: e.target.value })} /></div>
              <div><Label>Support Hours</Label><Input value={contact.hours} onChange={(e) => setContact({ ...contact, hours: e.target.value })} /></div>
            </div>
            <Button onClick={() => saveKey("contact_page_settings", contact)}>Save Contact Page</Button>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default AdminPages;
