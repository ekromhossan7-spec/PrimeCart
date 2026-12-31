import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import LandingPageRenderer from "@/components/landing/LandingPageRenderer";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  captureAttribution,
  initGA,
  initGTM,
  initPixel,
  trackEvent,
} from "@/lib/tracking";
import type { LandingPageRecord } from "@/lib/landingPages";

interface PublicLandingResponse extends LandingPageRecord {
  effective_tracking?: {
    enabled: boolean;
    pixel_id: string;
    ga_measurement_id: string;
    gtm_container_id: string;
  };
}

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  if (!content) return;
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = content;
}

const LandingPage = () => {
  const { slug } = useParams();
  const [page, setPage] = useState<PublicLandingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const trackedPageRef = useRef<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    captureAttribution(window.location.search);
    setLoading(true);
    api<PublicLandingResponse>(`/api/landing-pages/${encodeURIComponent(slug)}`)
      .then((res) => setPage(res))
      .catch(() => setPage(null))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (!page) return;
    const seo = page.seo || {};
    const docTitle = seo.meta_title || seo.og_title || page.title || "Prime Cart";
    document.title = docTitle;
    if (seo.meta_description) upsertMeta("name", "description", seo.meta_description);
    if (seo.meta_keywords) upsertMeta("name", "keywords", seo.meta_keywords);
    upsertMeta("property", "og:title", seo.og_title || docTitle);
    if (seo.og_description || seo.meta_description) {
      upsertMeta("property", "og:description", seo.og_description || seo.meta_description || "");
    }
    const ogImg = seo.og_image || page.product?.images?.[0] || "";
    if (ogImg) upsertMeta("property", "og:image", ogImg);

    if (seo.canonical_url) {
      let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!link) {
        link = document.createElement("link");
        link.rel = "canonical";
        document.head.appendChild(link);
      }
      link.href = seo.canonical_url;
    }

    if (trackedPageRef.current === page.id) return;
    trackedPageRef.current = page.id;

    const eff = page.effective_tracking;
    const skipPixel = !eff?.enabled;
    if (eff?.enabled) {
      if (eff.pixel_id) initPixel(eff.pixel_id);
      if (eff.ga_measurement_id) initGA(eff.ga_measurement_id);
      if (eff.gtm_container_id) initGTM(eff.gtm_container_id);
    }

    trackEvent("page_view", {
      landingPageId: page.id,
      productId: page.product?.id || null,
      contentName: page.title,
      pixelIdOverride: eff?.pixel_id || null,
      skipPixel,
    });

    if (page.product) {
      trackEvent("product_view", {
        landingPageId: page.id,
        productId: page.product.id,
        contentName: page.product.name,
        value: page.product.price,
        pixelIdOverride: eff?.pixel_id || null,
        skipPixel,
      });
    }
  }, [page]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary/[0.04] via-background to-primary/[0.06]">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!page) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 text-center space-y-4 bg-gradient-to-br from-primary/[0.04] via-background to-primary/[0.06]">
        <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Page Not Available</h1>
        <p className="text-sm text-muted-foreground max-w-md">
          This promotional page may have ended or is currently unpublished.
        </p>
        <Button asChild>
          <Link to="/shop">Browse Prime Cart Store</Link>
        </Button>
      </div>
    );
  }

  return (
    <LandingPageRenderer
      landingPageId={page.id}
      title={page.title}
      template={page.template}
      sections={page.sections}
      product={page.product || null}
      pixelIdOverride={page.effective_tracking?.enabled ? page.effective_tracking.pixel_id : null}
    />
  );
};

export default LandingPage;
