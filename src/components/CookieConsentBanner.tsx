import { useEffect, useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getConsentStatus, getTrackingConfig, setConsentStatus, type ConsentStatus } from "@/lib/tracking";

const CookieConsentBanner = () => {
  const [status, setStatus] = useState<ConsentStatus>(() => getConsentStatus());
  const [shouldShow, setShouldShow] = useState(false);

  useEffect(() => {
    if (status !== "unset") return;
    if (window.location.pathname.startsWith("/admin")) return;
    let active = true;
    void getTrackingConfig().then((cfg) => {
      if (!active) return;
      if (cfg.enabled && (cfg.pixel_id || cfg.ga_measurement_id || cfg.gtm_container_id)) {
        setShouldShow(true);
      }
    });
    return () => {
      active = false;
    };
  }, [status]);

  if (!shouldShow || status !== "unset") return null;

  const choose = (choice: "granted" | "denied") => {
    setConsentStatus(choice);
    setStatus(choice);
    setShouldShow(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie and analytics preferences"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 rounded-2xl border border-border bg-card/95 backdrop-blur-md shadow-xl p-4"
    >
      <div className="flex items-start gap-3">
        <div className="h-9 w-9 shrink-0 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
          <ShieldCheck className="h-4.5 w-4.5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-semibold text-sm text-foreground">Privacy & Cookies</h2>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => choose("denied")}
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            We use analytics cookies to measure page performance and improve offers. You can accept or decline optional tracking.
          </p>
          <div className="flex items-center gap-2 mt-3">
            <Button size="sm" className="h-8 text-xs px-3.5" onClick={() => choose("granted")}>
              Accept
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs px-3.5" onClick={() => choose("denied")}>
              Decline
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CookieConsentBanner;
