import { useEffect, useState } from "react";
import { api } from "@/lib/api";

const DEFAULT_ANNOUNCEMENTS = [
  "Fast nationwide delivery across Bangladesh",
  "Curated original gadgets & smart accessories",
  "Direct order confirmation with live order tracking",
  "Dedicated customer support via Live Chat",
];

const TopBar = () => {
  const [announcements, setAnnouncements] = useState<string[]>(DEFAULT_ANNOUNCEMENTS);

  useEffect(() => {
    api<Record<string, unknown>>("/api/settings?keys=top_bar_announcements")
      .then((res) => {
        if (Array.isArray(res.top_bar_announcements) && res.top_bar_announcements.length > 0) {
          setAnnouncements(res.top_bar_announcements.map(String));
        }
      })
      .catch(() => {});
  }, []);

  const repeated = [...announcements, ...announcements];

  return (
    <div className="bg-primary text-primary-foreground overflow-hidden h-9 flex items-center text-xs font-medium tracking-wide">
      <div className="animate-marquee flex items-center gap-12 whitespace-nowrap">
        {repeated.map((text, i) => (
          <span key={i} className="inline-flex items-center gap-12">
            <span>{text}</span>
            <span aria-hidden="true" className="opacity-40">·</span>
          </span>
        ))}
      </div>
    </div>
  );
};

export default TopBar;
