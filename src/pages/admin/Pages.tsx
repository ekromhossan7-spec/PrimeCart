import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2, Palette, ShieldCheck } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SingleImageUpload from "@/components/admin/SingleImageUpload";
import { api } from "@/lib/api";
import { toast } from "sonner";

const AdminPages = () => {
  const [hero, setHero] = useState({
    show_text: true,
    badge: "Prime Cart Official Delivery",
    tags: "Fast Delivery, Original Gadgets, Live Tracking",
    title: "",
    subtitle: "",
    button_text: "Shop Collection",
    button_link: "/shop",
  });
  const [adBanner, setAdBanner] = useState({ title: "", image_url: "", link_url: "/shop", active: false });
  const [guarantee, setGuarantee] = useState({
    active: true,
    title: "100% Money Back Guarantee",
    description: "If you're not completely satisfied with your purchase, return it within 7 days for a full refund. No questions asked.",
  });
  const [announcements, setAnnouncements] = useState("");
  const [sliders, setSliders] = useState<any[]>([]);
  const [newSlider, setNewSlider] = useState({ image_url: "", link_url: "/shop" });
  const [about, setAbout] = useState({ title: "About Prime Cart", subtitle: "", body: "" });
  const [contact, setContact] = useState({ title: "Contact Us", subtitle: "", phone: "", email: "", address: "", hours: "" });

  const loadAll = async () => {
    const [settings, sl] = await Promise.all([
      api<Record<string, any>>("/api/settings?keys=hero_settings,ad_banner_settings,guarantee_banner_settings,top_bar_announcements,about_page_settings,contact_page_settings").catch(() => ({} as Record<string, any>)),
      api<any[]>("/api/admin/sliders").catch(() => []),
    ]);
    if (settings.hero_settings) {
      const hs = settings.hero_settings;
      setHero((p) => ({
        ...p,
        show_text: hs.show_text !== false,
        badge: hs.badge ?? p.badge,
        title: hs.title ?? p.title,
        subtitle: hs.subtitle ?? p.subtitle,
        button_text: hs.button_text ?? p.button_text,
        button_link: hs.button_link ?? p.button_link,
        tags: Array.isArray(hs.tags) ? hs.tags.join(", ") : String(hs.tags ?? p.tags),
      }));
    }
    if (settings.ad_banner_settings) setAdBanner((p) => ({ ...p, ...settings.ad_banner_settings }));
    if (settings.guarantee_banner_settings) {
      const gb = settings.guarantee_banner_settings;
      setGuarantee((p) => ({
        active: gb.active !== false,
        title: gb.title ?? p.title,
        description: gb.description ?? p.description,
      }));
    }
    if (Array.isArray(settings.top_bar_announcements)) setAnnouncements(settings.top_bar_announcements.join("\n"));
    if (settings.about_page_settings) setAbout((p) => ({ ...p, ...settings.about_page_settings }));
    if (settings.contact_page_settings) setContact((p) => ({ ...p, ...settings.contact_page_settings }));
    setSliders(sl);
  };

  useEffect(() => { loadAll(); }, []);

  const saveKey = async (key: string, value: unknown) => {
    try {
      await api(`/api/admin/settings/${key}`, { method: "PUT", body: JSON.stringify({ value }) });
      toast.success("Saved successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save changes");
    }
  };

  const addSlider = async () => {
    if (!newSlider.image_url) return;
    try {
      await api("/api/admin/sliders", { method: "POST", body: JSON.stringify({ ...newSlider, sort_order: sliders.length, active: true }) });
      setNewSlider({ image_url: "", link_url: "/shop" });
      toast.success("Slider added");
      loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add slider");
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

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display font-bold text-2xl">Pages Management</h1>
        <p className="text-sm text-muted-foreground">Customize Home, About, and Contact page content.</p>
      </div>

      <Tabs defaultValue="home" className="space-y-6">
        <TabsList>
          <TabsTrigger value="home">Home</TabsTrigger>
          <TabsTrigger value="about">About</TabsTrigger>
          <TabsTrigger value="contact">Contact</TabsTrigger>
        </TabsList>

        <TabsContent value="home" className="space-y-6">
          <Card className="p-6 border-border space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-base">Hero Banner (Full Background Image · 30% Text Overlay)</h2>
              <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs">
                <Link to="/admin/settings">
                  <Palette className="h-3.5 w-3.5 text-primary" /> Brand Color Settings
                </Link>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Hero shadows, overlay glow, official delivery badge, tag boxes, and CTA button gradients automatically follow your configured Brand Color in Store Settings.
            </p>
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hero.show_text}
                onChange={(e) => setHero({ ...hero, show_text: e.target.checked })}
                className="h-4 w-4 accent-primary rounded cursor-pointer"
              />
              Show hero banner text content
            </label>
            <div className="space-y-3">
              <div><Label>Official Badge Text</Label><Input value={hero.badge} onChange={(e) => setHero({ ...hero, badge: e.target.value })} placeholder="Prime Cart Official Delivery" /></div>
              <div><Label>Hero Tags (comma-separated)</Label><Input value={hero.tags} onChange={(e) => setHero({ ...hero, tags: e.target.value })} placeholder="Fast Delivery, Original Gadgets, Live Tracking" /></div>
              <div><Label>Headline</Label><Input value={hero.title} onChange={(e) => setHero({ ...hero, title: e.target.value })} /></div>
              <div><Label>Subtitle</Label><Textarea value={hero.subtitle} onChange={(e) => setHero({ ...hero, subtitle: e.target.value })} rows={2} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Button Text</Label><Input value={hero.button_text} onChange={(e) => setHero({ ...hero, button_text: e.target.value })} /></div>
                <div><Label>Button Link</Label><Input value={hero.button_link} onChange={(e) => setHero({ ...hero, button_link: e.target.value })} /></div>
              </div>
            </div>
            <Button
              onClick={() =>
                saveKey("hero_settings", {
                  ...hero,
                  tags: hero.tags.split(",").map((s) => s.trim()).filter(Boolean),
                })
              }
            >
              Save Hero
            </Button>
          </Card>

          <Card className="p-6 border-border space-y-4">
            <h2 className="font-semibold text-base">Hero Image Sliders</h2>
            <div className="space-y-3">
              {sliders.map((s) => (
                <div key={s.id} className="flex items-center gap-3 border rounded-lg p-2">
                  <img src={s.image_url} alt="Slider" referrerPolicy="no-referrer" className="h-14 w-24 object-cover rounded" />
                  <span className="text-xs text-muted-foreground flex-1 truncate">{s.link_url || "/shop"}</span>
                  <Button size="icon" variant="ghost" className="text-destructive" onClick={() => deleteSlider(s.id)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ))}
            </div>
            <div className="border-t pt-4 space-y-3">
              <SingleImageUpload image={newSlider.image_url} onChange={(image_url) => setNewSlider({ ...newSlider, image_url })} />
              <div className="flex gap-2">
                <Input value={newSlider.link_url} onChange={(e) => setNewSlider({ ...newSlider, link_url: e.target.value })} placeholder="Link URL (/shop)" />
                <Button onClick={addSlider} className="gap-1.5"><Plus className="h-4 w-4" /> Add Slider</Button>
              </div>
            </div>
          </Card>

          <Card className="p-6 border-border space-y-4">
            <h2 className="font-semibold text-base">Top Bar Announcements</h2>
            <Textarea value={announcements} onChange={(e) => setAnnouncements(e.target.value)} rows={4} placeholder="One announcement per line..." />
            <Button onClick={() => saveKey("top_bar_announcements", announcements.split("\n").map((s) => s.trim()).filter(Boolean))}>Save Announcements</Button>
          </Card>

          <Card className="p-6 border-border space-y-4">
            <h2 className="font-semibold text-base">Mid-Page Ad Banner</h2>
            <SingleImageUpload image={adBanner.image_url} onChange={(image_url) => setAdBanner({ ...adBanner, image_url })} />
            <Input value={adBanner.link_url} onChange={(e) => setAdBanner({ ...adBanner, link_url: e.target.value })} placeholder="Link URL (/shop)" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={adBanner.active} onChange={(e) => setAdBanner({ ...adBanner, active: e.target.checked })} />
              Show ad banner on homepage
            </label>
            <Button onClick={() => saveKey("ad_banner_settings", adBanner)}>Save Ad Banner</Button>
          </Card>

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
              <p className="font-display font-bold text-lg mt-2">{guarantee.title || "100% Money Back Guarantee"}</p>
              <p className="text-xs opacity-80 max-w-md mx-auto mt-1 leading-relaxed">
                {guarantee.description || "If you're not completely satisfied with your purchase, return it within 7 days for a full refund. No questions asked."}
              </p>
            </div>
            <Button onClick={() => saveKey("guarantee_banner_settings", guarantee)}>Save Guarantee Banner</Button>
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
