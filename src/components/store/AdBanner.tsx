import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";

const AdBanner = () => {
  const [banner, setBanner] = useState<{ image_url?: string; link_url?: string; title?: string; active?: boolean } | null>(null);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=ad_banner_settings")
      .then((res) => {
        if (res.ad_banner_settings && res.ad_banner_settings.active && res.ad_banner_settings.image_url) {
          setBanner(res.ad_banner_settings);
        }
      })
      .catch(() => {});
  }, []);

  if (!banner?.image_url) return null;

  return (
    <section className="container mx-auto px-4 py-8">
      <Link to={banner.link_url || "/shop"} className="block rounded-2xl overflow-hidden border border-border">
        <img
          src={banner.image_url}
          alt={banner.title || "Featured promotion"}
          referrerPolicy="no-referrer"
          className="w-full max-h-[300px] object-cover"
        />
      </Link>
    </section>
  );
};

export default AdBanner;
