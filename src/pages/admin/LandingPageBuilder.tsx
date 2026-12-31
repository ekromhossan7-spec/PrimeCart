import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Save,
  Plus,
  Trash2,
  Monitor,
  Smartphone,
  ExternalLink,
  Eye,
  EyeOff,
  Layers,
  Settings2,
  Search as SearchIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import SingleImageUpload from "@/components/admin/SingleImageUpload";
import LandingPageRenderer from "@/components/landing/LandingPageRenderer";
import { api } from "@/lib/api";
import {
  createDefaultSection,
  SECTION_TYPE_META,
  slugifyLanding,
  TEMPLATE_OPTIONS,
  type LandingPageRecord,
  type LandingPageStatus,
  type LandingPageTemplate,
  type LandingSection,
  type LandingSectionType,
  type LandingSeoConfig,
  type LandingTrackingConfig,
  type LiveProductRecord,
} from "@/lib/landingPages";
import { toast } from "sonner";

type BuilderTab = "sections" | "details" | "seo";

const LandingPageBuilder = () => {
  const { id } = useParams();
  const isEditing = Boolean(id && id !== "new");
  const navigate = useNavigate();

  const [products, setProducts] = useState<LiveProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [tab, setTab] = useState<BuilderTab>("sections");
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");
  const [slugTouched, setSlugTouched] = useState(isEditing);
  const [expandedSectionId, setExpandedSectionId] = useState<string | null>(null);
  const [addType, setAddType] = useState<LandingSectionType>("features");

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [productId, setProductId] = useState("");
  const [template, setTemplate] = useState<LandingPageTemplate>("direct_conversion");
  const [status, setStatus] = useState<LandingPageStatus>("draft");
  const [sections, setSections] = useState<LandingSection[]>(() =>
    TEMPLATE_OPTIONS[0].defaultSections()
  );
  const [seo, setSeo] = useState<LandingSeoConfig>({});
  const [tracking, setTracking] = useState<LandingTrackingConfig>({
    enabled: true,
    pixel_id_override: "",
    ga_measurement_id: "",
    gtm_container_id: "",
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const prodList = await api<LiveProductRecord[]>("/api/admin/products");
        if (!active) return;
        setProducts(prodList);
        if (isEditing && id) {
          const existing = await api<LandingPageRecord>(`/api/admin/landing-pages/${id}`);
          if (!active) return;
          setTitle(existing.title);
          setSlug(existing.slug);
          setCampaignName(existing.campaign_name || "");
          setProductId(existing.product_id);
          setTemplate(existing.template);
          setStatus(existing.status);
          setSections(existing.sections || []);
          setSeo(existing.seo || {});
          setTracking({
            enabled: existing.tracking?.enabled !== false,
            pixel_id_override: existing.tracking?.pixel_id_override || "",
            ga_measurement_id: existing.tracking?.ga_measurement_id || "",
            gtm_container_id: existing.tracking?.gtm_container_id || "",
          });
          setExpandedSectionId(existing.sections?.[0]?.id || null);
        } else if (prodList[0]) {
          setProductId(prodList[0].id);
          setExpandedSectionId("sec-hero");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load builder");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [id, isEditing]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) || null,
    [products, productId]
  );

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugTouched) {
      setSlug(slugifyLanding(val));
    }
  };

  const applyTemplate = (tplId: LandingPageTemplate) => {
    setTemplate(tplId);
    const tpl = TEMPLATE_OPTIONS.find((t) => t.id === tplId);
    if (tpl && !isEditing) {
      const next = tpl.defaultSections();
      setSections(next);
      setExpandedSectionId(next[0]?.id || null);
    }
  };

  const updateSection = (secId: string, patch: Partial<LandingSection>) => {
    setSections((prev) => prev.map((s) => (s.id === secId ? { ...s, ...patch } : s)));
  };

  const moveSection = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeSection = (secId: string) => {
    setSections((prev) => prev.filter((s) => s.id !== secId));
    if (expandedSectionId === secId) setExpandedSectionId(null);
  };

  const addSection = () => {
    const created = createDefaultSection(addType);
    setSections((prev) => [...prev, created]);
    setExpandedSectionId(created.id);
    toast.success(`Added ${SECTION_TYPE_META[addType].label}`);
  };

  const handleSave = async (overrideStatus?: LandingPageStatus) => {
    const finalSlug = slugifyLanding(slug);
    if (!title.trim()) {
      toast.error("Enter a landing page title");
      setTab("details");
      return;
    }
    if (!finalSlug) {
      toast.error("Enter a valid URL slug");
      setTab("details");
      return;
    }
    if (!productId) {
      toast.error("Select an associated product");
      setTab("details");
      return;
    }

    const nextStatus = overrideStatus || status;
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        slug: finalSlug,
        product_id: productId,
        template,
        status: nextStatus,
        campaign_name: campaignName.trim(),
        sections,
        seo,
        tracking,
      };
      if (isEditing && id) {
        const updated = await api<LandingPageRecord>(`/api/admin/landing-pages/${id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setStatus(updated.status);
        setSlug(updated.slug);
        toast.success(
          overrideStatus === "published" ? "Landing page published!" : "Landing page saved"
        );
      } else {
        const created = await api<LandingPageRecord>("/api/admin/landing-pages", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Landing page created");
        navigate(`/admin/landing-pages/${created.id}`, { replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save landing page");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-20 flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="outline" size="icon" asChild className="h-9 w-9 shrink-0">
            <Link to="/admin/landing-pages" aria-label="Back to landing pages">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="font-display font-bold text-lg sm:text-xl text-foreground truncate">
              {isEditing ? `Edit: ${title || "Landing Page"}` : "Create Landing Page"}
            </h1>
            <p className="text-xs text-muted-foreground font-mono truncate">
              /landing/{slugifyLanding(slug) || "your-slug"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isEditing && status === "published" && (
            <Button variant="outline" size="sm" asChild className="gap-1.5">
              <Link to={`/landing/${slug}`}>
                <ExternalLink className="h-3.5 w-3.5" /> View Live
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => handleSave()} disabled={saving} className="gap-1.5">
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save"}
          </Button>
          <Button
            size="sm"
            onClick={() => handleSave("published")}
            disabled={saving}
            className="gap-1.5"
          >
            {isEditing && status === "published" ? "Update & Keep Live" : "Save & Publish"}
          </Button>
        </div>
      </div>

      {/* Split Workspace: Controls + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Editor Panel */}
        <div className="xl:col-span-5 space-y-4">
          {/* Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/40 p-1">
            {(
              [
                { id: "details", label: "Setup", icon: Settings2 },
                { id: "sections", label: "Sections", icon: Layers },
                { id: "seo", label: "SEO & Pixel", icon: SearchIcon },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                    tab === t.id
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          {tab === "details" && (
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <div>
                <Label htmlFor="lp-title">Landing Page Title *</Label>
                <Input
                  id="lp-title"
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="e.g. Winter Flash Sale – Wireless Earbuds"
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="lp-slug">Custom URL Slug *</Label>
                <div className="flex items-center mt-1">
                  <span className="h-10 px-3 flex items-center rounded-l-md border border-r-0 border-input bg-muted text-xs text-muted-foreground font-mono">
                    /landing/
                  </span>
                  <Input
                    id="lp-slug"
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(slugifyLanding(e.target.value));
                    }}
                    placeholder="winter-earbuds-offer"
                    className="rounded-l-none font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="lp-campaign">Campaign Name (for order attribution)</Label>
                <Input
                  id="lp-campaign"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g. FB Ads – Eid Offer"
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="lp-product">Linked Store Product *</Label>
                <select
                  id="lp-product"
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="mt-1 w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select a product...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ৳{p.price.toLocaleString()} ({p.in_stock ? "In Stock" : "Out of Stock"})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Price, discounts, stock status, images, and variants sync automatically from this product.
                </p>
              </div>
              <div>
                <Label htmlFor="lp-status">Page Status</Label>
                <select
                  id="lp-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as LandingPageStatus)}
                  className="mt-1 w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published (Live)</option>
                  <option value="unpublished">Unpublished</option>
                </select>
              </div>
              <div className="space-y-2 pt-2 border-t border-border">
                <Label>Design Template</Label>
                <div className="grid gap-2">
                  {TEMPLATE_OPTIONS.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl.id)}
                      className={`text-left rounded-xl border p-3 transition-all ${
                        template === tpl.id
                          ? "border-primary bg-primary/[0.06]"
                          : "border-border hover:border-primary/40"
                      }`}
                    >
                      <p className="font-semibold text-sm text-foreground">{tpl.name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{tpl.description}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "sections" && (
            <div className="space-y-3">
              {/* Add Section Bar */}
              <div className="rounded-xl border border-border bg-card p-3 flex items-center gap-2">
                <select
                  value={addType}
                  onChange={(e) => setAddType(e.target.value as LandingSectionType)}
                  className="flex-1 h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  {Object.entries(SECTION_TYPE_META).map(([type, meta]) => (
                    <option key={type} value={type}>
                      {meta.label}
                    </option>
                  ))}
                </select>
                <Button size="sm" onClick={addSection} className="gap-1 h-9">
                  <Plus className="h-3.5 w-3.5" /> Add Block
                </Button>
              </div>

              {/* Section Stack */}
              <div className="space-y-2.5">
                {sections.map((sec, idx) => {
                  const meta = SECTION_TYPE_META[sec.type];
                  const isOpen = expandedSectionId === sec.id;
                  return (
                    <div
                      key={sec.id}
                      className={`rounded-xl border bg-card transition-all ${
                        sec.enabled ? "border-border" : "border-border/60 opacity-70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => setExpandedSectionId(isOpen ? null : sec.id)}
                          className="flex-1 text-left min-w-0"
                        >
                          <p className="font-semibold text-xs text-foreground truncate">{meta.label}</p>
                          <p className="text-[11px] text-muted-foreground truncate">{sec.title || meta.description}</p>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            disabled={idx === 0}
                            onClick={() => moveSection(idx, -1)}
                            title="Move up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            disabled={idx === sections.length - 1}
                            onClick={() => moveSection(idx, 1)}
                            title="Move down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => updateSection(sec.id, { enabled: !sec.enabled })}
                            title={sec.enabled ? "Hide block" : "Show block"}
                          >
                            {sec.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            onClick={() => removeSection(sec.id)}
                            title="Remove block"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="px-3.5 pb-4 pt-2 border-t border-border/70 space-y-3">
                          {["hero", "offer", "product_info", "gallery", "features", "testimonials", "faq", "cta", "order_form", "custom_content"].includes(sec.type) && (
                            <div>
                              <Label className="text-xs">Heading</Label>
                              <Input
                                value={sec.title || ""}
                                onChange={(e) => updateSection(sec.id, { title: e.target.value })}
                                className="mt-1 h-8 text-xs"
                              />
                            </div>
                          )}

                          {["hero", "offer", "cta", "order_form"].includes(sec.type) && (
                            <div>
                              <Label className="text-xs">Subtitle</Label>
                              <Textarea
                                rows={2}
                                value={sec.subtitle || ""}
                                onChange={(e) => updateSection(sec.id, { subtitle: e.target.value })}
                                className="mt-1 text-xs"
                              />
                            </div>
                          )}

                          {sec.type === "hero" && (
                            <div>
                              <Label className="text-xs">Promo Badge</Label>
                              <Input
                                value={sec.badge || ""}
                                onChange={(e) => updateSection(sec.id, { badge: e.target.value })}
                                placeholder="e.g. Limited Offer"
                                className="mt-1 h-8 text-xs"
                              />
                            </div>
                          )}

                          {sec.type === "offer" && (
                            <div>
                              <Label className="text-xs">Highlight Eyebrow Text</Label>
                              <Input
                                value={sec.highlight_text || ""}
                                onChange={(e) => updateSection(sec.id, { highlight_text: e.target.value })}
                                className="mt-1 h-8 text-xs"
                              />
                            </div>
                          )}

                          {["hero", "offer", "cta", "order_form"].includes(sec.type) && (
                            <div>
                              <Label className="text-xs">Button Label</Label>
                              <Input
                                value={sec.button_text || ""}
                                onChange={(e) => updateSection(sec.id, { button_text: e.target.value })}
                                className="mt-1 h-8 text-xs"
                              />
                            </div>
                          )}

                          {sec.type === "custom_content" && (
                            <div>
                              <Label className="text-xs">Body Text</Label>
                              <Textarea
                                rows={4}
                                value={sec.body || ""}
                                onChange={(e) => updateSection(sec.id, { body: e.target.value })}
                                className="mt-1 text-xs"
                              />
                            </div>
                          )}

                          {["hero", "custom_content"].includes(sec.type) && (
                            <div className="space-y-1.5">
                              <Label className="text-xs">Section Image (optional)</Label>
                              <SingleImageUpload
                                image={sec.image_url || ""}
                                onChange={(url) => updateSection(sec.id, { image_url: url })}
                              />
                            </div>
                          )}

                          {sec.type === "features" && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <Label className="text-xs">Feature Points</Label>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[11px]"
                                  onClick={() =>
                                    updateSection(sec.id, {
                                      items: [...(sec.items || []), { title: "New Feature", description: "Short benefit detail." }],
                                    })
                                  }
                                >
                                  + Add Point
                                </Button>
                              </div>
                              {(sec.items || []).map((item, i) => (
                                <div key={i} className="rounded-lg border border-border p-2.5 space-y-1.5 bg-muted/20">
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      value={item.title}
                                      onChange={(e) => {
                                        const next = [...(sec.items || [])];
                                        next[i] = { ...next[i], title: e.target.value };
                                        updateSection(sec.id, { items: next });
                                      }}
                                      placeholder="Title"
                                      className="h-7 text-xs flex-1"
                                    />
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-7 w-7 text-destructive"
                                      onClick={() =>
                                        updateSection(sec.id, {
                                          items: (sec.items || []).filter((_, x) => x !== i),
                                        })
                                      }
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                  <Input
                                    value={item.description}
                                    onChange={(e) => {
                                      const next = [...(sec.items || [])];
                                      next[i] = { ...next[i], description: e.target.value };
                                      updateSection(sec.id, { items: next });
                                    }}
                                    placeholder="Description"
                                    className="h-7 text-xs"
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          {sec.type === "testimonials" && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <Label className="text-xs">Testimonials</Label>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[11px]"
                                  onClick={() =>
                                    updateSection(sec.id, {
                                      testimonials: [
                                        ...(sec.testimonials || []),
                                        { name: "Customer", rating: 5, location: "Dhaka", comment: "Loved this product!" },
                                      ],
                                    })
                                  }
                                >
                                  + Add Review
                                </Button>
                              </div>
                              {(sec.testimonials || []).map((t, i) => (
                                <div key={i} className="rounded-lg border border-border p-2.5 space-y-1.5 bg-muted/20">
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      value={t.name}
                                      onChange={(e) => {
                                        const next = [...(sec.testimonials || [])];
                                        next[i] = { ...next[i], name: e.target.value };
                                        updateSection(sec.id, { testimonials: next });
                                      }}
                                      placeholder="Name"
                                      className="h-7 text-xs flex-1"
                                    />
                                    <Input
                                      value={t.location || ""}
                                      onChange={(e) => {
                                        const next = [...(sec.testimonials || [])];
                                        next[i] = { ...next[i], location: e.target.value };
                                        updateSection(sec.id, { testimonials: next });
                                      }}
                                      placeholder="City"
                                      className="h-7 text-xs w-24"
                                    />
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-7 w-7 text-destructive"
                                      onClick={() =>
                                        updateSection(sec.id, {
                                          testimonials: (sec.testimonials || []).filter((_, x) => x !== i),
                                        })
                                      }
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                  <Textarea
                                    rows={2}
                                    value={t.comment}
                                    onChange={(e) => {
                                      const next = [...(sec.testimonials || [])];
                                      next[i] = { ...next[i], comment: e.target.value };
                                      updateSection(sec.id, { testimonials: next });
                                    }}
                                    placeholder="Quote"
                                    className="text-xs"
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          {sec.type === "faq" && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <Label className="text-xs">Questions</Label>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[11px]"
                                  onClick={() =>
                                    updateSection(sec.id, {
                                      faqs: [...(sec.faqs || []), { question: "Question?", answer: "Answer here." }],
                                    })
                                  }
                                >
                                  + Add FAQ
                                </Button>
                              </div>
                              {(sec.faqs || []).map((f, i) => (
                                <div key={i} className="rounded-lg border border-border p-2.5 space-y-1.5 bg-muted/20">
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      value={f.question}
                                      onChange={(e) => {
                                        const next = [...(sec.faqs || [])];
                                        next[i] = { ...next[i], question: e.target.value };
                                        updateSection(sec.id, { faqs: next });
                                      }}
                                      placeholder="Question"
                                      className="h-7 text-xs flex-1"
                                    />
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-7 w-7 text-destructive"
                                      onClick={() =>
                                        updateSection(sec.id, {
                                          faqs: (sec.faqs || []).filter((_, x) => x !== i),
                                        })
                                      }
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                  <Textarea
                                    rows={2}
                                    value={f.answer}
                                    onChange={(e) => {
                                      const next = [...(sec.faqs || [])];
                                      next[i] = { ...next[i], answer: e.target.value };
                                      updateSection(sec.id, { faqs: next });
                                    }}
                                    placeholder="Answer"
                                    className="text-xs"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "seo" && (
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <div className="space-y-3">
                <h2 className="font-semibold text-sm text-foreground">Search Engine Optimization</h2>
                <div>
                  <Label className="text-xs">Meta Title</Label>
                  <Input
                    value={seo.meta_title || ""}
                    onChange={(e) => setSeo({ ...seo, meta_title: e.target.value })}
                    placeholder={title || "Prime Cart Special Offer"}
                    className="mt-1 h-9 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Meta Description</Label>
                  <Textarea
                    rows={2}
                    value={seo.meta_description || ""}
                    onChange={(e) => setSeo({ ...seo, meta_description: e.target.value })}
                    className="mt-1 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Meta Keywords</Label>
                  <Input
                    value={seo.meta_keywords || ""}
                    onChange={(e) => setSeo({ ...seo, meta_keywords: e.target.value })}
                    placeholder="gadgets, offer, dhaka"
                    className="mt-1 h-9 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Open Graph Title (Facebook / Social)</Label>
                  <Input
                    value={seo.og_title || ""}
                    onChange={(e) => setSeo({ ...seo, og_title: e.target.value })}
                    className="mt-1 h-9 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Open Graph Description</Label>
                  <Textarea
                    rows={2}
                    value={seo.og_description || ""}
                    onChange={(e) => setSeo({ ...seo, og_description: e.target.value })}
                    className="mt-1 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Open Graph Image URL</Label>
                  <SingleImageUpload
                    image={seo.og_image || ""}
                    onChange={(url) => setSeo({ ...seo, og_image: url })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Canonical URL (optional)</Label>
                  <Input
                    value={seo.canonical_url || ""}
                    onChange={(e) => setSeo({ ...seo, canonical_url: e.target.value })}
                    placeholder="https://..."
                    className="mt-1 h-9 text-sm"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-border space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-semibold text-sm text-foreground">Page Tracking Override</h2>
                    <p className="text-[11px] text-muted-foreground">
                      Enable or override Pixel/GA IDs just for this campaign page.
                    </p>
                  </div>
                  <Switch
                    checked={tracking.enabled}
                    onCheckedChange={(v) => setTracking({ ...tracking, enabled: v })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Meta Pixel ID Override (optional)</Label>
                  <Input
                    value={tracking.pixel_id_override || ""}
                    onChange={(e) => setTracking({ ...tracking, pixel_id_override: e.target.value })}
                    placeholder="Leave blank to use global Pixel ID"
                    className="mt-1 h-9 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">GA4 Measurement ID Override (optional)</Label>
                  <Input
                    value={tracking.ga_measurement_id || ""}
                    onChange={(e) => setTracking({ ...tracking, ga_measurement_id: e.target.value })}
                    placeholder="G-XXXXXXXXXX"
                    className="mt-1 h-9 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">GTM Container ID Override (optional)</Label>
                  <Input
                    value={tracking.gtm_container_id || ""}
                    onChange={(e) => setTracking({ ...tracking, gtm_container_id: e.target.value })}
                    placeholder="GTM-XXXXXXX"
                    className="mt-1 h-9 font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Live Preview Panel */}
        <div className="xl:col-span-7 space-y-2.5 xl:sticky xl:top-4">
          <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-2">
            <span className="text-xs font-semibold text-muted-foreground">Live Preview</span>
            <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
              <button
                type="button"
                onClick={() => setPreviewViewport("desktop")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                  previewViewport === "desktop" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" /> Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewViewport("mobile")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                  previewViewport === "mobile" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> Mobile
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-muted/40 p-3 sm:p-4 max-h-[82vh] overflow-y-auto">
            <div
              className={`mx-auto rounded-xl border border-border overflow-hidden bg-background shadow-sm transition-all ${
                previewViewport === "mobile" ? "max-w-[400px]" : "w-full"
              }`}
            >
              <LandingPageRenderer
                title={title || "Preview Landing Page"}
                template={template}
                sections={sections}
                product={selectedProduct}
                previewMode
                viewportMode={previewViewport}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LandingPageBuilder;
