import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import type { CartItem } from "@/contexts/CartContext";

interface FormState {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  area: string;
  notes: string;
}

export function getCheckoutSessionId(): string {
  try {
    let sid = sessionStorage.getItem("bgb_checkout_session");
    if (!sid) {
      sid = `cs_${crypto.randomUUID()}`;
      sessionStorage.setItem("bgb_checkout_session", sid);
    }
    return sid;
  } catch {
    return `cs_${Date.now()}`;
  }
}

export function useAbandonedCheckout(
  form: FormState,
  items: CartItem[],
  subtotal: number,
  deliveryCharge: number,
  total: number
) {
  const completedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionId = getCheckoutSessionId();

  useEffect(() => {
    if (completedRef.current) return;
    if (items.length === 0) return;
    if (!form.phone && !form.name && !form.email) return;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (completedRef.current) return;
      api("/api/abandoned-checkouts", {
        method: "POST",
        body: JSON.stringify({
          session_id: sessionId,
          ...form,
          items,
          subtotal,
          delivery_charge: deliveryCharge,
          total,
        }),
      }).catch(() => {});
    }, 1500);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [form, items, subtotal, deliveryCharge, total, sessionId]);

  const markCompleted = () => {
    completedRef.current = true;
    try {
      sessionStorage.removeItem("bgb_checkout_session");
    } catch {
      // ignore
    }
  };

  return { sessionId, markCompleted };
}
