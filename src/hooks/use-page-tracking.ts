import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { api } from "@/lib/api";
import { captureAttribution, getVisitorId, trackEvent } from "@/lib/tracking";

export function usePageTracking() {
  const location = useLocation();

  useEffect(() => {
    if (location.pathname.startsWith("/admin")) return;
    captureAttribution(location.search);
    const visitorId = getVisitorId();
    api("/api/page-views", {
      method: "POST",
      body: JSON.stringify({
        visitor_id: visitorId,
        path: location.pathname + location.search,
        referrer: document.referrer || null,
      }),
    }).catch(() => {});

    // Dedicated landing pages emit their own PageView with landing_page_id
    if (!location.pathname.startsWith("/landing/")) {
      trackEvent("page_view");
    }
  }, [location.pathname, location.search]);
}
