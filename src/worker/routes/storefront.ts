import { z } from "zod";
import { jsonResponse } from "../../edge/auth.ts";
import { slugifyLanding } from "../../lib/landingPages.ts";
import {
  checkRateLimit,
  computeDiscount,
  extractClientIp,
  formatCategory,
  formatCoupon,
  formatLandingPage,
  formatOrder,
  formatProduct,
  formatReview,
  getSettingValue,
  newId,
  nowIso,
  parseJson,
  queryDb,
  readJson,
  toNum,
  type RouteContext,
  type WorkerRouter,
} from "../env.ts";
import { generateShortHex } from "../crypto-compat.ts";
import { OTP_SETTINGS_KEY } from "../otp-edge.ts";
import {
  classifyTrafficSource,
  getPublicTrackingSettingsEdge,
  readPagePixelOverride,
  sendMetaCapiEventEdge,
} from "../meta-capi-edge.ts";

const orderItemSchema = z.object({
  id: z.string().optional(),
  product_id: z.string().optional(),
  name: z.string().min(1).max(200),
  slug: z.string().optional(),
  price: z.number().nonnegative(),
  quantity: z.number().int().positive().max(999),
  image: z.string().optional().nullable(),
  color: z.string().optional().nullable(),
  size: z.string().optional().nullable(),
});

const createOrderSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(6).max(30),
  email: z.string().email().optional().or(z.literal("")).nullable(),
  address: z.string().trim().min(3).max(400),
  city: z.string().trim().max(80).optional().default("Dhaka"),
  area: z.string().trim().max(80).optional().default("inside_dhaka"),
  notes: z.string().max(500).optional().default(""),
  coupon_code: z.string().max(60).optional().nullable(),
  session_id: z.string().max(120).optional().nullable(),
  landing_page_id: z.string().max(120).optional().nullable(),
  visitor_id: z.string().max(120).optional().nullable(),
  utm_source: z.string().max(120).optional().nullable(),
  utm_medium: z.string().max(120).optional().nullable(),
  utm_campaign: z.string().max(160).optional().nullable(),
  utm_content: z.string().max(160).optional().nullable(),
  referrer: z.string().max(500).optional().nullable(),
  fbclid: z.string().max(250).optional().nullable(),
  gclid: z.string().max(250).optional().nullable(),
  event_id: z.string().max(120).optional().nullable(),
  fbp: z.string().max(200).optional().nullable(),
  fbc: z.string().max(200).optional().nullable(),
  event_source_url: z.string().max(500).optional().nullable(),
  items: z.array(orderItemSchema).min(1),
});

const trackingEventSchema = z.object({
  event_id: z.string().trim().min(4).max(120),
  event_name: z.enum(["page_view", "product_view", "add_to_cart", "initiate_checkout", "add_payment_info", "purchase"]),
  landing_page_id: z.string().max(120).optional().nullable(),
  product_id: z.string().max(120).optional().nullable(),
  visitor_id: z.string().max(120).optional().nullable(),
  session_id: z.string().max(120).optional().nullable(),
  path: z.string().max(300).optional().nullable(),
  referrer: z.string().max(500).optional().nullable(),
  utm_source: z.string().max(120).optional().nullable(),
  utm_medium: z.string().max(120).optional().nullable(),
  utm_campaign: z.string().max(160).optional().nullable(),
  utm_content: z.string().max(160).optional().nullable(),
  fbclid: z.string().max(250).optional().nullable(),
  gclid: z.string().max(250).optional().nullable(),
  value: z.number().nonnegative().optional().nullable(),
  currency: z.string().max(10).optional().default("BDT"),
  content_name: z.string().max(200).optional().nullable(),
  num_items: z.number().int().positive().max(999).optional().nullable(),
  fbp: z.string().max(200).optional().nullable(),
  fbc: z.string().max(200).optional().nullable(),
  event_source_url: z.string().max(500).optional().nullable(),
});

export function registerStorefrontRoutes(router: WorkerRouter) {
  router.get("/api/categories", async (rc: RouteContext) => {
    const r = await queryDb(rc.env, "SELECT * FROM categories ORDER BY sort_order ASC, name ASC");
    return jsonResponse(r.rows.map((row) => formatCategory(row as Record<string, unknown>)));
  });

  router.get("/api/products", async (rc: RouteContext) => {
    const featured = rc.url.searchParams.get("featured") === "true";
    const categorySlug = (rc.url.searchParams.get("category") || "").trim();
    const search = (rc.url.searchParams.get("search") || "").trim().toLowerCase();
    const limit = Math.min(Math.max(Number(rc.url.searchParams.get("limit") || 200), 1), 500);

    let sql = "SELECT p.* FROM products p";
    const args: (string | number)[] = [];
    const where: string[] = [];
    if (categorySlug) {
      sql += " INNER JOIN categories c ON c.id = p.category_id";
      where.push("c.slug = ?");
      args.push(categorySlug);
    }
    if (featured) where.push("p.featured = 1");
    if (search) {
      where.push("(LOWER(p.name) LIKE ? OR LOWER(COALESCE(p.short_description, '')) LIKE ? OR LOWER(COALESCE(p.sku, '')) LIKE ?)");
      const like = `%${search}%`;
      args.push(like, like, like);
    }
    if (where.length > 0) sql += ` WHERE ${where.join(" AND ")}`;
    sql += " ORDER BY p.created_at DESC LIMIT ?";
    args.push(limit);

    const r = await queryDb(rc.env, sql, args);
    return jsonResponse(r.rows.map((row) => formatProduct(row as Record<string, unknown>)));
  });

  router.get("/api/products/:slug", async (rc: RouteContext) => {
    const slug = rc.params.slug || "";
    const r = await queryDb(rc.env, "SELECT * FROM products WHERE slug = ?", [slug]);
    const row = r.rows[0];
    if (!row) return jsonResponse({ error: "Product not found." }, 404);
    const product = formatProduct(row as Record<string, unknown>);
    const reviewsRes = await queryDb(rc.env, "SELECT * FROM reviews WHERE product_id = ? AND approved = 1 ORDER BY created_at DESC", [product.id]);
    return jsonResponse({ product, reviews: reviewsRes.rows.map((rv) => formatReview(rv as Record<string, unknown>)) });
  });

  router.get("/api/products/:id/reviews", async (rc: RouteContext) => {
    const r = await queryDb(rc.env, "SELECT * FROM reviews WHERE product_id = ? AND approved = 1 ORDER BY created_at DESC", [rc.params.id]);
    return jsonResponse(r.rows.map((row) => formatReview(row as Record<string, unknown>)));
  });

  router.post("/api/reviews", async (rc: RouteContext) => {
    const body = await readJson(rc.request);
    const productId = String(body?.product_id || "").trim();
    const reviewerName = String(body?.reviewer_name || rc.authUser?.full_name || "Customer").trim().slice(0, 100);
    const rating = Math.min(5, Math.max(1, Math.round(Number(body?.rating || 5))));
    const comment = String(body?.comment || "").trim().slice(0, 1000);
    if (!productId || !reviewerName) return jsonResponse({ error: "Product and name are required." }, 400);
    const id = newId();
    const createdAt = nowIso();
    await queryDb(
      rc.env,
      "INSERT INTO reviews (id, product_id, user_id, reviewer_name, rating, comment, approved, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
      [id, productId, rc.authUser?.id || null, reviewerName, rating, comment, createdAt]
    );
    return jsonResponse({ id, product_id: productId, reviewer_name: reviewerName, rating, comment, approved: true, created_at: createdAt }, 201);
  });

  router.get("/api/sliders", async (rc: RouteContext) => {
    const r = await queryDb(rc.env, "SELECT * FROM hero_sliders WHERE active = 1 ORDER BY sort_order ASC, created_at DESC");
    return jsonResponse(
      r.rows.map((row) => ({
        id: String(row.id),
        image_url: String(row.image_url),
        link_url: row.link_url ? String(row.link_url) : null,
        sort_order: toNum(row.sort_order),
        active: Boolean(row.active),
      }))
    );
  });

  router.get("/api/settings", async (rc: RouteContext) => {
    const keysRaw = rc.url.searchParams.get("keys") || "";
    const keysParam = keysRaw ? keysRaw.split(",").map((k) => k.trim()).filter(Boolean) : [];
    const blockedKeys = new Set(["payment_settings", "moneyback_settings", OTP_SETTINGS_KEY]);
    const safeKeys = keysParam.filter((k) => !blockedKeys.has(k));
    if (keysParam.length > 0 && safeKeys.length === 0) return jsonResponse({});

    let rows;
    if (safeKeys.length > 0) {
      const placeholders = safeKeys.map(() => "?").join(",");
      rows = (await queryDb(rc.env, `SELECT key, value, updated_at FROM site_settings WHERE key IN (${placeholders})`, safeKeys)).rows;
    } else {
      rows = (await queryDb(rc.env, "SELECT key, value, updated_at FROM site_settings")).rows.filter((r) => !blockedKeys.has(String(r.key)));
    }
    const map: Record<string, unknown> = {};
    for (const r of rows) map[String(r.key)] = parseJson(r.value, {});
    return jsonResponse(map);
  });

  router.post("/api/coupons/validate", async (rc: RouteContext) => {
    const body = await readJson(rc.request);
    const code = String(body?.code || "").trim().toUpperCase();
    const items = Array.isArray(body?.items) ? body.items : [];
    const subtotal = toNum(body?.subtotal, 0);
    if (!code) return jsonResponse({ error: "Enter a coupon code." }, 400);

    const r = await queryDb(rc.env, "SELECT * FROM coupons WHERE UPPER(code) = ? LIMIT 1", [code]);
    const row = r.rows[0];
    if (!row) return jsonResponse({ error: "Invalid coupon code." }, 404);
    const coupon = formatCoupon(row as Record<string, unknown>);
    if (!coupon.active) return jsonResponse({ error: "This coupon is no longer active." }, 400);
    if (coupon.max_uses && coupon.used_count >= coupon.max_uses) return jsonResponse({ error: "This coupon has reached its usage limit." }, 400);
    const now = Date.now();
    if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now) return jsonResponse({ error: "This coupon is not active yet." }, 400);
    if (coupon.expires_at && new Date(coupon.expires_at).getTime() < now) return jsonResponse({ error: "This coupon has expired." }, 400);
    if (coupon.min_order_amount && subtotal < coupon.min_order_amount) return jsonResponse({ error: `Minimum order of ৳${coupon.min_order_amount.toLocaleString()} required.` }, 400);
    const discount = computeDiscount(coupon, items, subtotal);
    if (discount <= 0) return jsonResponse({ error: "This coupon does not apply to the items in your cart." }, 400);
    return jsonResponse({ coupon, discount });
  });

  router.post("/api/orders", async (rc: RouteContext) => {
    const parsed = createOrderSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Please complete all required order fields." }, 400);
    const data = parsed.data;

    let subtotal = 0;
    const normalizedItems: Array<Record<string, unknown>> = [];
    for (const item of data.items) {
      const pid = item.product_id || item.id;
      let unitPrice = item.price;
      if (pid) {
        const pr = await queryDb(rc.env, "SELECT id, name, price, in_stock, stock_quantity FROM products WHERE id = ?", [pid]);
        const prow = pr.rows[0];
        if (prow) {
          if (!Boolean(prow.in_stock)) return jsonResponse({ error: `"${String(prow.name)}" is currently out of stock.` }, 400);
          const qtyAvail = toNum(prow.stock_quantity, 0);
          if (qtyAvail > 0 && item.quantity > qtyAvail) return jsonResponse({ error: `Only ${qtyAvail} left in stock for "${String(prow.name)}".` }, 400);
          unitPrice = toNum(prow.price, item.price);
        }
      }
      subtotal += unitPrice * item.quantity;
      normalizedItems.push({
        id: pid || newId(),
        product_id: pid || null,
        name: item.name,
        slug: item.slug || null,
        price: unitPrice,
        quantity: item.quantity,
        image: item.image || null,
        color: item.color || null,
        size: item.size || null,
      });
    }

    let discountAmount = 0;
    let appliedCouponId: string | null = null;
    let appliedCouponCode: string | null = null;
    if (data.coupon_code && data.coupon_code.trim()) {
      const cr = await queryDb(rc.env, "SELECT * FROM coupons WHERE UPPER(code) = ? LIMIT 1", [data.coupon_code.trim().toUpperCase()]);
      if (cr.rows[0]) {
        const coupon = formatCoupon(cr.rows[0] as Record<string, unknown>);
        const d = computeDiscount(coupon, normalizedItems as Array<{ id?: string; product_id?: string; price: number; quantity: number }>, subtotal);
        if (d > 0) {
          discountAmount = d;
          appliedCouponId = coupon.id;
          appliedCouponCode = coupon.code;
        }
      }
    }

    const rates = await getSettingValue<{ inside_dhaka: number; outside_dhaka: number }>(rc.env, "shipping_rates", { inside_dhaka: 70, outside_dhaka: 130 });
    const freeDelivery = await getSettingValue<{ enabled: boolean; min_amount: number }>(rc.env, "free_delivery", { enabled: false, min_amount: 3000 });
    const discountedSubtotal = Math.max(0, subtotal - discountAmount);
    const isFree = freeDelivery.enabled && discountedSubtotal >= toNum(freeDelivery.min_amount, 0);
    const deliveryCharge = isFree ? 0 : data.area === "outside_dhaka" ? toNum(rates.outside_dhaka, 130) : toNum(rates.inside_dhaka, 70);
    const total = discountedSubtotal + deliveryCharge;

    const orderId = newId();
    const orderNumber = `PC-${Date.now().toString(36).toUpperCase()}-${generateShortHex(2).toUpperCase()}`;
    const now = nowIso();
    const shippingAddress = { name: data.name, phone: data.phone, email: data.email || null, address: data.address, city: data.city, area: data.area };

    let sourceType = "general_shop";
    let verifiedLandingPageId: string | null = null;
    let sourceLabel = "General Shop";
    let landingPagePixelOverride: string | null = null;
    let landingPageTrackingEnabled = true;

    if (data.landing_page_id) {
      const lpRes = await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ? LIMIT 1", [data.landing_page_id]);
      if (lpRes.rows[0]) {
        const lpRow = lpRes.rows[0] as Record<string, unknown>;
        sourceType = "landing_page";
        verifiedLandingPageId = String(lpRow.id);
        sourceLabel = `Landing Page – ${String(lpRow.campaign_name || "").trim() || String(lpRow.title || "Landing Page").trim()}`;
        const po = readPagePixelOverride(lpRow);
        landingPageTrackingEnabled = po.enabled;
        landingPagePixelOverride = po.pixelId;
      }
    }

    const utmSource = (data.utm_source || "").trim().slice(0, 120) || null;
    const utmMedium = (data.utm_medium || "").trim().slice(0, 120) || null;
    const utmCampaign = (data.utm_campaign || "").trim().slice(0, 160) || null;
    const utmContent = (data.utm_content || "").trim().slice(0, 160) || null;
    const cleanReferrer = (data.referrer || "").trim().slice(0, 500) || null;
    const trafficSource = classifyTrafficSource({ utmSource, utmMedium, referrer: cleanReferrer, fbclid: data.fbclid, gclid: data.gclid });
    const metaEventId = (data.event_id || "").trim().slice(0, 120) || `purchase_${orderId}`;

    await queryDb(
      rc.env,
      `INSERT INTO orders (
        id, order_number, user_id, guest_email, guest_phone, shipping_address, items,
        subtotal, delivery_charge, discount_amount, coupon_code, total, order_status, notes,
        source_type, landing_page_id, source_label, traffic_source,
        utm_source, utm_medium, utm_campaign, utm_content, meta_event_id,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId, orderNumber, rc.authUser?.id || null, data.email || null, data.phone, JSON.stringify(shippingAddress), JSON.stringify(normalizedItems),
        subtotal, deliveryCharge, discountAmount, appliedCouponCode, total, data.notes || "",
        sourceType, verifiedLandingPageId, sourceLabel, trafficSource,
        utmSource, utmMedium, utmCampaign, utmContent, metaEventId, now, now,
      ]
    );

    try {
      await queryDb(
        rc.env,
        `INSERT OR IGNORE INTO tracking_events (
          id, event_id, event_name, landing_page_id, product_id, order_id,
          visitor_id, session_id, path, referrer, traffic_source,
          utm_source, utm_medium, utm_campaign, utm_content, value, currency, created_at
        ) VALUES (?, ?, 'purchase', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BDT', ?)`,
        [
          newId(), metaEventId, verifiedLandingPageId,
          normalizedItems[0]?.product_id ? String(normalizedItems[0].product_id) : null, orderId,
          (data.visitor_id || "").slice(0, 120) || null, (data.session_id || "").slice(0, 120) || null,
          verifiedLandingPageId ? `/landing/${verifiedLandingPageId}` : "/checkout",
          cleanReferrer, trafficSource, utmSource, utmMedium, utmCampaign, utmContent, total, now,
        ]
      );
    } catch {
      // non-fatal analytics failure
    }

    if (appliedCouponId) {
      await queryDb(rc.env, "UPDATE coupons SET used_count = used_count + 1, updated_at = ? WHERE id = ?", [now, appliedCouponId]);
    }
    if (data.session_id) {
      await queryDb(
        rc.env,
        "UPDATE abandoned_checkouts SET status = 'recovered', recovered_order_id = ?, recovered_at = ?, updated_at = ? WHERE session_id = ? AND status = 'abandoned'",
        [orderId, now, now, data.session_id]
      );
    }

    if (landingPageTrackingEnabled) {
      const contentIds = normalizedItems.map((i) => String(i.product_id || i.id || "")).filter(Boolean);
      const numItems = normalizedItems.reduce((sum, i) => sum + Number(i.quantity || 1), 0);
      const capiPromise = sendMetaCapiEventEdge(rc.env, {
        eventName: "Purchase",
        eventId: metaEventId,
        eventSourceUrl: data.event_source_url || null,
        pixelIdOverride: landingPagePixelOverride,
        clientIp: extractClientIp(rc.request),
        userAgent: rc.request.headers.get("user-agent") || "",
        email: data.email || null,
        phone: data.phone,
        fbp: data.fbp || null,
        fbc: data.fbc || null,
        value: total,
        currency: "BDT",
        contentIds,
        contentName: normalizedItems[0]?.name ? String(normalizedItems[0].name) : orderNumber,
        numItems,
        orderId: orderNumber,
      });
      rc.ctx?.waitUntil(capiPromise);
    }

    const createdRes = await queryDb(rc.env, "SELECT * FROM orders WHERE id = ?", [orderId]);
    return jsonResponse(formatOrder(createdRes.rows[0] as Record<string, unknown>), 201);
  });

  router.get("/api/orders/lookup", async (rc: RouteContext) => {
    const orderNumber = (rc.url.searchParams.get("order") || "").trim().toUpperCase();
    const phone = (rc.url.searchParams.get("phone") || "").trim();
    if (!orderNumber && !phone) return jsonResponse({ error: "Provide an order number or phone number." }, 400);
    if (orderNumber) {
      const r = await queryDb(rc.env, "SELECT * FROM orders WHERE UPPER(order_number) = ? AND trashed_at IS NULL LIMIT 1", [orderNumber]);
      if (!r.rows[0]) return jsonResponse({ error: "Order not found." }, 404);
      return jsonResponse([formatOrder(r.rows[0] as Record<string, unknown>)]);
    }
    const r = await queryDb(rc.env, "SELECT * FROM orders WHERE guest_phone LIKE ? AND trashed_at IS NULL ORDER BY created_at DESC LIMIT 10", [`%${phone}%`]);
    return jsonResponse(r.rows.map((row) => formatOrder(row as Record<string, unknown>)));
  });

  router.post("/api/abandoned-checkouts", async (rc: RouteContext) => {
    const body = await readJson(rc.request);
    const sessionId = String(body?.session_id || "").trim().slice(0, 120);
    if (!sessionId) return jsonResponse({ error: "Session ID required." }, 400);
    const now = nowIso();
    const existing = await queryDb(rc.env, "SELECT id FROM abandoned_checkouts WHERE session_id = ? AND status = 'abandoned' LIMIT 1", [sessionId]);
    const itemsJson = JSON.stringify(Array.isArray(body?.items) ? body.items : []);
    const name = String(body?.name || "").slice(0, 120) || null;
    const phone = String(body?.phone || "").slice(0, 30) || null;
    const email = String(body?.email || "").slice(0, 200) || null;
    const address = String(body?.address || "").slice(0, 400) || null;
    const area = String(body?.area || "").slice(0, 80) || null;
    const city = String(body?.city || "").slice(0, 80) || null;
    const notes = String(body?.notes || "").slice(0, 400) || null;
    const subtotal = toNum(body?.subtotal, 0);
    const deliveryCharge = toNum(body?.delivery_charge, 0);
    const total = toNum(body?.total, subtotal + deliveryCharge);

    if (existing.rows[0]) {
      await queryDb(
        rc.env,
        `UPDATE abandoned_checkouts SET name = ?, phone = ?, email = ?, address = ?, area = ?, city = ?, notes = ?,
         items = ?, subtotal = ?, delivery_charge = ?, total = ?, updated_at = ? WHERE id = ?`,
        [name, phone, email, address, area, city, notes, itemsJson, subtotal, deliveryCharge, total, now, String(existing.rows[0].id)]
      );
      return jsonResponse({ id: String(existing.rows[0].id) });
    }
    const id = newId();
    await queryDb(
      rc.env,
      `INSERT INTO abandoned_checkouts (
        id, session_id, user_id, name, phone, email, address, area, city, notes,
        items, subtotal, delivery_charge, total, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'abandoned', ?, ?)`,
      [id, sessionId, rc.authUser?.id || null, name, phone, email, address, area, city, notes, itemsJson, subtotal, deliveryCharge, total, now, now]
    );
    return jsonResponse({ id }, 201);
  });

  router.post("/api/page-views", async (rc: RouteContext) => {
    try {
      const body = await readJson(rc.request);
      const visitorId = String(body?.visitor_id || "").trim().slice(0, 120);
      const pagePath = String(body?.path || "/").trim().slice(0, 300);
      if (!visitorId) return new Response(null, { status: 204 });
      await queryDb(
        rc.env,
        "INSERT INTO page_views (id, visitor_id, user_id, path, referrer, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          newId(),
          visitorId,
          rc.authUser?.id || null,
          pagePath,
          body?.referrer ? String(body.referrer).slice(0, 400) : null,
          rc.request.headers.get("user-agent") ? String(rc.request.headers.get("user-agent")).slice(0, 300) : null,
          nowIso(),
        ]
      );
      return jsonResponse({ ok: true }, 201);
    } catch {
      return new Response(null, { status: 204 });
    }
  });

  router.get("/api/chat/room", async (rc: RouteContext) => {
    const sessionId = (rc.url.searchParams.get("session_id") || "").trim();
    if (!sessionId) return jsonResponse({ error: "session_id required" }, 400);
    const r = await queryDb(rc.env, "SELECT * FROM chat_rooms WHERE session_id = ? LIMIT 1", [sessionId]);
    const room = r.rows[0] || null;
    if (!room) return jsonResponse({ room: null, messages: [] });
    const msgs = await queryDb(rc.env, "SELECT * FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC", [String(room.id)]);
    return jsonResponse({ room, messages: msgs.rows });
  });

  router.post("/api/chat/room", async (rc: RouteContext) => {
    const body = await readJson(rc.request);
    const sessionId = String(body?.session_id || "").trim().slice(0, 120);
    const visitorName = String(body?.visitor_name || "Visitor").trim().slice(0, 100);
    const visitorEmail = body?.visitor_email ? String(body.visitor_email).trim().slice(0, 200) : null;
    if (!sessionId) return jsonResponse({ error: "session_id required" }, 400);
    const existing = await queryDb(rc.env, "SELECT * FROM chat_rooms WHERE session_id = ? LIMIT 1", [sessionId]);
    if (existing.rows[0]) return jsonResponse({ room: existing.rows[0] });
    const id = newId();
    const now = nowIso();
    await queryDb(
      rc.env,
      "INSERT INTO chat_rooms (id, session_id, visitor_name, visitor_email, status, unread_admin, unread_visitor, created_at, updated_at) VALUES (?, ?, ?, ?, 'open', 0, 0, ?, ?)",
      [id, sessionId, visitorName, visitorEmail, now, now]
    );
    const created = (await queryDb(rc.env, "SELECT * FROM chat_rooms WHERE id = ?", [id])).rows[0];
    return jsonResponse({ room: created }, 201);
  });

  router.post("/api/chat/messages", async (rc: RouteContext) => {
    const body = await readJson(rc.request);
    const roomId = String(body?.room_id || "").trim();
    const senderName = String(body?.sender_name || "Visitor").trim().slice(0, 100);
    const text = String(body?.message || "").trim().slice(0, 2000);
    if (!roomId || !text) return jsonResponse({ error: "Message text is required." }, 400);
    const roomRes = await queryDb(rc.env, "SELECT * FROM chat_rooms WHERE id = ?", [roomId]);
    if (!roomRes.rows[0]) return jsonResponse({ error: "Chat room not found." }, 404);
    const id = newId();
    const now = nowIso();
    await queryDb(
      rc.env,
      "INSERT INTO chat_messages (id, room_id, sender_type, sender_name, message, read, created_at) VALUES (?, ?, 'visitor', ?, ?, 0, ?)",
      [id, roomId, senderName, text, now]
    );
    await queryDb(
      rc.env,
      "UPDATE chat_rooms SET last_message = ?, last_message_at = ?, unread_admin = unread_admin + 1, status = 'open', updated_at = ? WHERE id = ?",
      [text, now, now, roomId]
    );
    const msg = (await queryDb(rc.env, "SELECT * FROM chat_messages WHERE id = ?", [id])).rows[0];
    return jsonResponse(msg, 201);
  });

  router.get("/api/tracking/config", async (rc: RouteContext) => {
    return jsonResponse(await getPublicTrackingSettingsEdge(rc.env));
  });

  router.post("/api/tracking/event", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`track:${ip}`, 180, 60_000).allowed) {
      return jsonResponse({ error: "Too many tracking events." }, 429);
    }
    const parsed = trackingEventSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: "Invalid event payload." }, 400);
    const d = parsed.data;

    let verifiedLpId: string | null = null;
    let pageTrackingEnabled = true;
    let pixelIdOverride: string | null = null;
    if (d.landing_page_id) {
      const lpRes = await queryDb(rc.env, "SELECT id, tracking FROM landing_pages WHERE id = ? LIMIT 1", [d.landing_page_id]);
      if (lpRes.rows[0]) {
        verifiedLpId = String(lpRes.rows[0].id);
        const po = readPagePixelOverride(lpRes.rows[0] as Record<string, unknown>);
        pageTrackingEnabled = po.enabled;
        pixelIdOverride = po.pixelId;
      }
    }
    const trafficSource = classifyTrafficSource({ utmSource: d.utm_source, utmMedium: d.utm_medium, referrer: d.referrer, fbclid: d.fbclid, gclid: d.gclid });
    const insertRes = await queryDb(
      rc.env,
      `INSERT OR IGNORE INTO tracking_events (
        id, event_id, event_name, landing_page_id, product_id, order_id,
        visitor_id, session_id, path, referrer, traffic_source,
        utm_source, utm_medium, utm_campaign, utm_content, value, currency, created_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(), d.event_id, d.event_name, verifiedLpId, d.product_id || null,
        d.visitor_id || null, d.session_id || null, d.path || "/", d.referrer || null, trafficSource,
        d.utm_source || null, d.utm_medium || null, d.utm_campaign || null, d.utm_content || null,
        d.value ?? null, d.currency || "BDT", nowIso(),
      ]
    );
    const wasInserted = Number(insertRes.rowsAffected || 0) > 0;
    if (wasInserted && pageTrackingEnabled) {
      const capiEventMap: Record<string, "PageView" | "ViewContent" | "AddToCart" | "InitiateCheckout" | "AddPaymentInfo"> = {
        page_view: "PageView",
        product_view: "ViewContent",
        add_to_cart: "AddToCart",
        initiate_checkout: "InitiateCheckout",
        add_payment_info: "AddPaymentInfo",
      };
      const capiName = capiEventMap[d.event_name];
      if (capiName) {
        const p = sendMetaCapiEventEdge(rc.env, {
          eventName: capiName,
          eventId: d.event_id,
          eventSourceUrl: d.event_source_url || null,
          pixelIdOverride,
          clientIp: ip,
          userAgent: rc.request.headers.get("user-agent") || "",
          fbp: d.fbp || null,
          fbc: d.fbc || null,
          value: d.value ?? undefined,
          currency: d.currency || "BDT",
          contentIds: d.product_id ? [d.product_id] : undefined,
          contentName: d.content_name || undefined,
          numItems: d.num_items ?? undefined,
        });
        rc.ctx?.waitUntil(p);
      }
    }
    return jsonResponse({ ok: true, deduplicated: !wasInserted }, 202);
  });

  router.get("/api/landing-pages/:slug", async (rc: RouteContext) => {
    const slug = slugifyLanding(rc.params.slug || "");
    if (!slug) return jsonResponse({ error: "Landing page not found." }, 404);
    const lpRes = await queryDb(rc.env, "SELECT * FROM landing_pages WHERE slug = ? AND status = 'published' LIMIT 1", [slug]);
    if (!lpRes.rows[0]) return jsonResponse({ error: "Landing page not found." }, 404);
    const page = formatLandingPage(lpRes.rows[0] as Record<string, unknown>);
    const prodRes = await queryDb(rc.env, "SELECT * FROM products WHERE id = ? LIMIT 1", [page.product_id]);
    const product = prodRes.rows[0] ? formatProduct(prodRes.rows[0] as Record<string, unknown>) : null;
    const globalTracking = await getPublicTrackingSettingsEdge(rc.env);
    return jsonResponse({
      ...page,
      product,
      effective_tracking: {
        enabled: globalTracking.enabled && page.tracking.enabled,
        pixel_id: page.tracking.pixel_id_override || globalTracking.pixel_id,
        ga_measurement_id: page.tracking.ga_measurement_id || globalTracking.ga_measurement_id,
        gtm_container_id: page.tracking.gtm_container_id || globalTracking.gtm_container_id,
      },
    });
  });
}
