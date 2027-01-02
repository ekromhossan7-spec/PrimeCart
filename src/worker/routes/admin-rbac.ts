import { z } from "zod";
import { getUserAccessEdge, jsonResponse, revokeAllUserSessionsEdge } from "../../edge/auth.ts";
import { encryptSecretEdge, isEncryptionConfiguredEdge } from "../../edge/crypto.ts";
import { slugifyLanding } from "../../lib/landingPages.ts";
import {
  PERMISSION_MODULES,
  permissionGranted,
  sanitizePermissions,
} from "../../lib/permissions.ts";
import {
  extractClientIp,
  formatLandingPage,
  formatProduct,
  newId,
  nowIso,
  parseJson,
  queryDb,
  readJson,
  requireAdminAccess,
  requireAnyPermission,
  requirePermission,
  toNum,
  type RouteContext,
  type WorkerEnv,
  type WorkerRouter,
} from "../env.ts";
import {
  generateShortHex,
  hashPasswordWorker,
  makePhoneOnlyEmailPlaceholder,
  normalizeIdentifier,
  publicEmail,
} from "../crypto-compat.ts";
import {
  getAdminTrackingSettingsEdge,
  getRawTrackingSettingsEdge,
  sendMetaCapiEventEdge,
} from "../meta-capi-edge.ts";
import { actorFromContext, recordAuditLogEdge } from "./inventory-audit.ts";

const roleSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().max(300).optional().default(""),
  permissions: z.array(z.string()).default([]),
});

const trackingSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  pixel_id: z.string().trim().max(40).optional().default(""),
  capi_access_token: z.string().max(1000).optional(),
  clear_capi_token: z.boolean().optional().default(false),
  test_event_code: z.string().trim().max(80).optional().default(""),
  ga_measurement_id: z.string().trim().max(40).optional().default(""),
  gtm_container_id: z.string().trim().max(40).optional().default(""),
});

const landingPageSchema = z.object({
  title: z.string().trim().min(1).max(160),
  slug: z.string().trim().max(160).optional(),
  product_id: z.string().trim().min(1),
  template: z.enum(["direct_conversion", "storytelling", "comparison", "flash_deal"]).optional().default("direct_conversion"),
  status: z.enum(["draft", "published", "unpublished"]).optional().default("draft"),
  campaign_name: z.string().trim().max(160).optional().default(""),
  sections: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  seo: z.record(z.string(), z.unknown()).optional().default({}),
  tracking: z.record(z.string(), z.unknown()).optional().default({}),
});

const createEmployeeSchema = z.object({
  full_name: z.string().trim().min(1, "Full name is required.").max(120),
  identifier: z.string().trim().min(3, "Enter a valid email address or mobile number.").max(200),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
  role_ids: z.array(z.string().min(1)).default([]),
});

const updateEmployeeSchema = z.object({
  full_name: z.string().trim().min(1).max(120).optional(),
  password: z.string().min(6).max(128).optional(),
  role_ids: z.array(z.string().min(1)).optional(),
});

function hasAllRequestedPermissions(user: { isAdmin: boolean; permissions: string[] } | null, requested: string[]): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  return requested.every((p) => permissionGranted(user.permissions, user.isAdmin, p));
}

async function validateAssignableRoles(
  env: WorkerEnv,
  actor: { isAdmin: boolean; permissions: string[] } | null,
  roleIds: string[]
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const uniqueIds = Array.from(new Set(roleIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { ok: true };
  for (const rid of uniqueIds) {
    const r = await queryDb(env, "SELECT id, name, permissions FROM custom_roles WHERE id = ?", [rid]);
    const row = r.rows[0];
    if (!row) return { ok: false, status: 400, error: "One or more selected roles do not exist." };
    const perms = sanitizePermissions(parseJson<string[]>(row.permissions, []));
    if (!hasAllRequestedPermissions(actor, perms)) {
      return {
        ok: false,
        status: 403,
        error: `You cannot assign the role "${String(row.name)}" because it includes permissions above your access level.`,
      };
    }
  }
  return { ok: true };
}

export function registerAdminRbacRoutes(router: WorkerRouter) {
  router.get("/api/admin/permissions", (rc: RouteContext) => {
    const guard = requireAdminAccess(rc);
    if (guard instanceof Response) return guard;
    return jsonResponse({ modules: PERMISSION_MODULES });
  });

  router.get("/api/admin/roles", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "roles.view", "employees.view", "employees.create", "employees.edit");
    if (guard instanceof Response) return guard;
    const r = await queryDb(
      rc.env,
      `SELECT cr.id, cr.name, cr.description, cr.permissions, cr.created_at, cr.updated_at,
              COUNT(ucr.user_id) as employee_count
       FROM custom_roles cr
       LEFT JOIN user_custom_roles ucr ON ucr.role_id = cr.id
       GROUP BY cr.id
       ORDER BY cr.name ASC`
    );
    return jsonResponse(
      r.rows.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        description: row.description ? String(row.description) : "",
        permissions: sanitizePermissions(parseJson<string[]>(row.permissions, [])),
        employee_count: toNum(row.employee_count, 0),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      }))
    );
  });

  router.post("/api/admin/roles", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "roles.create");
    if (guard instanceof Response) return guard;
    const parsed = roleSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid role details." }, 400);
    const cleanPerms = sanitizePermissions(parsed.data.permissions);
    if (!hasAllRequestedPermissions(rc.authUser, cleanPerms)) return jsonResponse({ error: "You cannot grant permissions that you do not possess." }, 403);
    if ((await queryDb(rc.env, "SELECT id FROM custom_roles WHERE LOWER(name) = LOWER(?)", [parsed.data.name])).rows.length > 0) {
      return jsonResponse({ error: "A role with this name already exists." }, 409);
    }
    const id = newId();
    const now = nowIso();
    await queryDb(rc.env, "INSERT INTO custom_roles (id, name, description, permissions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [id, parsed.data.name, parsed.data.description, JSON.stringify(cleanPerms), now, now]);
    await recordAuditLogEdge(rc.env, {
      actor: actorFromContext(rc),
      action: "role.created",
      module: "roles",
      entity_type: "role",
      entity_id: id,
      entity_label: parsed.data.name,
      details: { permissions_count: cleanPerms.length },
    });
    return jsonResponse({ id, name: parsed.data.name, description: parsed.data.description, permissions: cleanPerms, employee_count: 0, created_at: now, updated_at: now }, 201);
  });

  router.put("/api/admin/roles/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "roles.edit");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const existing = await queryDb(rc.env, "SELECT * FROM custom_roles WHERE id = ?", [id]);
    if (existing.rows.length === 0) return jsonResponse({ error: "Role not found." }, 404);
    const parsed = roleSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid role details." }, 400);
    const cleanPerms = sanitizePermissions(parsed.data.permissions);
    const oldPerms = sanitizePermissions(parseJson<string[]>(existing.rows[0].permissions, []));
    if (!hasAllRequestedPermissions(rc.authUser, oldPerms) || !hasAllRequestedPermissions(rc.authUser, cleanPerms)) {
      return jsonResponse({ error: "You cannot modify permissions beyond your own access level." }, 403);
    }
    const now = nowIso();
    await queryDb(rc.env, "UPDATE custom_roles SET name = ?, description = ?, permissions = ?, updated_at = ? WHERE id = ?", [parsed.data.name, parsed.data.description, JSON.stringify(cleanPerms), now, id]);
    await recordAuditLogEdge(rc.env, {
      actor: actorFromContext(rc),
      action: "role.updated",
      module: "roles",
      entity_type: "role",
      entity_id: id,
      entity_label: parsed.data.name,
      details: { permissions_count: cleanPerms.length },
    });
    const cnt = await queryDb(rc.env, "SELECT COUNT(*) as cnt FROM user_custom_roles WHERE role_id = ?", [id]);
    return jsonResponse({ id, name: parsed.data.name, description: parsed.data.description, permissions: cleanPerms, employee_count: toNum(cnt.rows[0]?.cnt, 0), created_at: String(existing.rows[0].created_at), updated_at: now });
  });

  router.delete("/api/admin/roles/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "roles.delete");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const existing = await queryDb(rc.env, "SELECT id, name, permissions FROM custom_roles WHERE id = ?", [id]);
    if (existing.rows.length === 0) return jsonResponse({ error: "Role not found." }, 404);
    const oldPerms = sanitizePermissions(parseJson<string[]>(existing.rows[0].permissions, []));
    if (!hasAllRequestedPermissions(rc.authUser, oldPerms)) return jsonResponse({ error: "You cannot delete a role above your access level." }, 403);
    await queryDb(rc.env, "DELETE FROM user_custom_roles WHERE role_id = ?", [id]);
    await queryDb(rc.env, "DELETE FROM custom_roles WHERE id = ?", [id]);
    await recordAuditLogEdge(rc.env, {
      actor: actorFromContext(rc),
      action: "role.deleted",
      module: "roles",
      entity_type: "role",
      entity_id: id,
      entity_label: String(existing.rows[0].name || id),
    });
    return jsonResponse({ ok: true });
  });

  router.get("/api/admin/employees", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "employees.view");
    if (guard instanceof Response) return guard;
    const r = await queryDb(
      rc.env,
      `SELECT DISTINCT u.id, u.email, u.full_name, u.phone, u.created_at, u.updated_at
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'admin'
       LEFT JOIN user_custom_roles ucr ON ucr.user_id = u.id
       WHERE ur.role = 'admin' OR ucr.role_id IS NOT NULL
       ORDER BY u.created_at DESC`
    );
    const out = [];
    for (const row of r.rows) {
      const uid = String(row.id);
      const access = await getUserAccessEdge(rc.env, uid);
      out.push({
        id: uid,
        email: publicEmail(row.email),
        full_name: row.full_name ? String(row.full_name) : null,
        phone: row.phone ? String(row.phone) : null,
        isAdmin: access.isAdmin,
        customRoles: access.customRoles,
        permissions_count: access.permissions.length,
        created_at: String(row.created_at),
        updated_at: String(row.updated_at || row.created_at),
      });
    }
    return jsonResponse(out);
  });

  router.get("/api/admin/employees/lookup", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "employees.create", "employees.edit");
    if (guard instanceof Response) return guard;
    const q = (rc.url.searchParams.get("q") || "").trim().toLowerCase();
    if (q.length < 2) return jsonResponse([]);
    const like = `%${q}%`;
    const r = await queryDb(
      rc.env,
      `SELECT u.id, u.email, u.full_name, u.phone
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'admin'
       WHERE ur.user_id IS NULL
         AND (LOWER(u.email) LIKE ? OR LOWER(COALESCE(u.phone, '')) LIKE ? OR LOWER(COALESCE(u.full_name, '')) LIKE ?)
       LIMIT 10`,
      [like, like, like]
    );
    return jsonResponse(
      r.rows.map((row) => ({
        id: String(row.id),
        email: publicEmail(row.email),
        full_name: row.full_name ? String(row.full_name) : null,
        phone: row.phone ? String(row.phone) : null,
      }))
    );
  });

  router.post("/api/admin/employees", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "employees.create");
    if (guard instanceof Response) return guard;
    const body = await readJson(rc.request);
    const rawIdentifier = String(body?.identifier || body?.email || "").trim();
    const parsed = createEmployeeSchema.safeParse({
      full_name: body?.full_name,
      identifier: rawIdentifier,
      password: body?.password,
      role_ids: Array.isArray(body?.role_ids) ? body.role_ids.map(String) : [],
    });
    if (!parsed.success) {
      return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid employee details." }, 400);
    }
    const normalized = normalizeIdentifier(parsed.data.identifier);
    if (!normalized) return jsonResponse({ error: "Enter a valid email address or mobile number." }, 400);

    const roleCheck = await validateAssignableRoles(rc.env, rc.authUser, parsed.data.role_ids);
    if (!roleCheck.ok) return jsonResponse({ error: roleCheck.error }, roleCheck.status);

    const { channel, value } = normalized;
    const existing =
      channel === "email"
        ? await queryDb(rc.env, "SELECT id FROM users WHERE email = ?", [value])
        : await queryDb(rc.env, "SELECT id FROM users WHERE phone_normalized = ?", [value]);
    if (existing.rows.length > 0) {
      return jsonResponse(
        {
          error:
            channel === "email"
              ? "An account with this email already exists. Edit their role from the employee list or use another email."
              : "An account with this mobile number already exists.",
        },
        409
      );
    }

    const userId = newId();
    const now = nowIso();
    const { hash, salt } = await hashPasswordWorker(parsed.data.password);
    const dbEmail = channel === "email" ? value : makePhoneOnlyEmailPlaceholder(value);
    const dbPhone = channel === "phone" ? value : null;
    const dbPhoneNormalized = channel === "phone" ? value : null;

    await queryDb(
      rc.env,
      `INSERT INTO users (
        id, email, password_hash, salt, full_name, phone, phone_normalized,
        email_verified, phone_verified, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, dbEmail, hash, salt, parsed.data.full_name, dbPhone, dbPhoneNormalized, channel === "email" ? 1 : 0, channel === "phone" ? 1 : 0, now, now]
    );
    await queryDb(rc.env, "INSERT OR IGNORE INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, 'user', ?)", [newId(), userId, now]);
    for (const rid of Array.from(new Set(parsed.data.role_ids))) {
      await queryDb(rc.env, "INSERT OR IGNORE INTO user_custom_roles (id, user_id, role_id, created_at) VALUES (?, ?, ?, ?)", [newId(), userId, rid, now]);
    }
    const access = await getUserAccessEdge(rc.env, userId);
    await recordAuditLogEdge(rc.env, {
      actor: actorFromContext(rc),
      action: "employee.created",
      module: "employees",
      entity_type: "employee",
      entity_id: userId,
      entity_label: `${parsed.data.full_name} (${value})`,
      details: { roles: access.customRoles.map((r) => r.name) },
    });
    return jsonResponse(
      {
        id: userId,
        email: channel === "email" ? value : null,
        full_name: parsed.data.full_name,
        phone: dbPhone,
        isAdmin: access.isAdmin,
        customRoles: access.customRoles,
        permissions_count: access.permissions.length,
        created_at: now,
        updated_at: now,
      },
      201
    );
  });

  router.put("/api/admin/employees/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "employees.edit");
    if (guard instanceof Response) return guard;
    const targetId = rc.params.id;
    const parsed = updateEmployeeSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) {
      return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid employee update." }, 400);
    }

    const userRow = (await queryDb(rc.env, "SELECT id FROM users WHERE id = ?", [targetId])).rows[0];
    if (!userRow) return jsonResponse({ error: "Employee account not found." }, 404);

    const targetAccess = await getUserAccessEdge(rc.env, targetId);
    if (targetAccess.isAdmin && !rc.authUser?.isAdmin) {
      return jsonResponse({ error: "Only the business owner can edit an administrator account." }, 403);
    }
    if (!rc.authUser?.isAdmin && !hasAllRequestedPermissions(rc.authUser, targetAccess.permissions)) {
      return jsonResponse({ error: "You cannot modify an employee who has permissions above your own access level." }, 403);
    }

    if (parsed.data.role_ids !== undefined) {
      if (!rc.authUser?.isAdmin && targetId === rc.authUser?.id) {
        return jsonResponse({ error: "You cannot change your own role assignment." }, 403);
      }
      const roleCheck = await validateAssignableRoles(rc.env, rc.authUser, parsed.data.role_ids);
      if (!roleCheck.ok) return jsonResponse({ error: roleCheck.error }, roleCheck.status);
    }

    const now = nowIso();
    if (parsed.data.full_name !== undefined) {
      await queryDb(rc.env, "UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?", [parsed.data.full_name, now, targetId]);
    }
    if (parsed.data.password && parsed.data.password.length >= 6) {
      const { hash, salt } = await hashPasswordWorker(parsed.data.password);
      await queryDb(rc.env, "UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?", [hash, salt, now, targetId]);
      await revokeAllUserSessionsEdge(rc.env, targetId);
    }
    if (parsed.data.role_ids !== undefined) {
      await queryDb(rc.env, "DELETE FROM user_custom_roles WHERE user_id = ?", [targetId]);
      for (const rid of Array.from(new Set(parsed.data.role_ids))) {
        await queryDb(rc.env, "INSERT OR IGNORE INTO user_custom_roles (id, user_id, role_id, created_at) VALUES (?, ?, ?, ?)", [newId(), targetId, rid, now]);
      }
    }

    const nextAccess = await getUserAccessEdge(rc.env, targetId);
    const updated = (await queryDb(rc.env, "SELECT id, email, full_name, phone, created_at, updated_at FROM users WHERE id = ?", [targetId])).rows[0];
    return jsonResponse({
      id: targetId,
      email: publicEmail(updated?.email),
      full_name: updated?.full_name ? String(updated.full_name) : null,
      phone: updated?.phone ? String(updated.phone) : null,
      isAdmin: nextAccess.isAdmin,
      customRoles: nextAccess.customRoles,
      permissions_count: nextAccess.permissions.length,
      created_at: String(updated?.created_at || now),
      updated_at: String(updated?.updated_at || now),
    });
  });

  router.delete("/api/admin/employees/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "employees.delete");
    if (guard instanceof Response) return guard;
    const targetId = rc.params.id;
    if (targetId === rc.authUser?.id) return jsonResponse({ error: "You cannot remove your own access." }, 400);
    const targetAccess = await getUserAccessEdge(rc.env, targetId);
    if (targetAccess.isAdmin) {
      return jsonResponse({ error: "The business owner account cannot be removed." }, 403);
    }
    if (!rc.authUser?.isAdmin && !hasAllRequestedPermissions(rc.authUser, targetAccess.permissions)) {
      return jsonResponse({ error: "You cannot remove an employee who has permissions above your own access level." }, 403);
    }
    await queryDb(rc.env, "DELETE FROM user_custom_roles WHERE user_id = ?", [targetId]);
    await revokeAllUserSessionsEdge(rc.env, targetId);
    return jsonResponse({ ok: true });
  });

  router.get("/api/admin/landing-pages", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "landing_pages.view");
    if (guard instanceof Response) return guard;
    const [lpRes, prodRes, viewsRes, ordersRes] = await Promise.all([
      queryDb(rc.env, "SELECT * FROM landing_pages ORDER BY created_at DESC"),
      queryDb(rc.env, "SELECT * FROM products"),
      queryDb(rc.env, "SELECT landing_page_id, COUNT(*) AS views FROM tracking_events WHERE landing_page_id IS NOT NULL AND event_name = 'page_view' GROUP BY landing_page_id"),
      queryDb(rc.env, "SELECT landing_page_id, COUNT(*) AS orders, COALESCE(SUM(CASE WHEN order_status != 'cancelled' THEN total ELSE 0 END), 0) AS revenue FROM orders WHERE landing_page_id IS NOT NULL AND trashed_at IS NULL GROUP BY landing_page_id"),
    ]);
    const prodMap = new Map(prodRes.rows.map((r) => { const p = formatProduct(r as Record<string, unknown>); return [p.id, p]; }));
    const viewMap = new Map(viewsRes.rows.map((r) => [String(r.landing_page_id), toNum(r.views, 0)]));
    const ordMap = new Map(ordersRes.rows.map((r) => [String(r.landing_page_id), { orders: toNum(r.orders, 0), revenue: toNum(r.revenue, 0) }]));
    return jsonResponse(
      lpRes.rows.map((row) => {
        const page = formatLandingPage(row as Record<string, unknown>);
        const views = viewMap.get(page.id) || 0;
        const ord = ordMap.get(page.id) || { orders: 0, revenue: 0 };
        return { ...page, product: prodMap.get(page.product_id) || null, stats: { views, orders: ord.orders, revenue: ord.revenue, conversion_rate: views > 0 ? Number(((ord.orders / views) * 100).toFixed(2)) : 0 } };
      })
    );
  });

  router.get("/api/admin/landing-pages/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "landing_pages.view");
    if (guard instanceof Response) return guard;
    const lpRes = await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ? LIMIT 1", [rc.params.id]);
    if (!lpRes.rows[0]) return jsonResponse({ error: "Landing page not found." }, 404);
    const page = formatLandingPage(lpRes.rows[0] as Record<string, unknown>);
    const prodRes = await queryDb(rc.env, "SELECT * FROM products WHERE id = ? LIMIT 1", [page.product_id]);
    return jsonResponse({ ...page, product: prodRes.rows[0] ? formatProduct(prodRes.rows[0] as Record<string, unknown>) : null });
  });

  router.post("/api/admin/landing-pages", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "landing_pages.create");
    if (guard instanceof Response) return guard;
    const parsed = landingPageSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid landing page data." }, 400);
    const d = parsed.data;
    const baseSlug = slugifyLanding(d.slug || d.title);
    let slug = baseSlug || `page-${generateShortHex(3)}`;
    if ((await queryDb(rc.env, "SELECT id FROM landing_pages WHERE slug = ?", [slug])).rows.length > 0) slug = `${slug}-${generateShortHex(2)}`;
    const id = newId();
    const now = nowIso();
    await queryDb(
      rc.env,
      `INSERT INTO landing_pages (id, title, slug, product_id, template, status, campaign_name, sections, seo, tracking, created_by, created_at, updated_at, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, d.title, slug, d.product_id, d.template, d.status, d.campaign_name, JSON.stringify(d.sections), JSON.stringify(d.seo), JSON.stringify(d.tracking), rc.authUser?.id || null, now, now, d.status === "published" ? now : null]
    );
    const created = (await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ?", [id])).rows[0];
    return jsonResponse(formatLandingPage(created as Record<string, unknown>), 201);
  });

  router.put("/api/admin/landing-pages/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "landing_pages.edit");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const existing = (await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ?", [id])).rows[0];
    if (!existing) return jsonResponse({ error: "Landing page not found." }, 404);
    const parsed = landingPageSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid landing page data." }, 400);
    const d = parsed.data;
    const baseSlug = slugifyLanding(d.slug || d.title);
    let slug = baseSlug || String(existing.slug);
    if ((await queryDb(rc.env, "SELECT id FROM landing_pages WHERE slug = ? AND id != ?", [slug, id])).rows.length > 0) slug = `${slug}-${generateShortHex(2)}`;
    const now = nowIso();
    const publishedAt = d.status === "published" ? (existing.published_at ? String(existing.published_at) : now) : existing.published_at;
    await queryDb(
      rc.env,
      `UPDATE landing_pages SET title = ?, slug = ?, product_id = ?, template = ?, status = ?, campaign_name = ?, sections = ?, seo = ?, tracking = ?, updated_at = ?, published_at = ? WHERE id = ?`,
      [d.title, slug, d.product_id, d.template, d.status, d.campaign_name, JSON.stringify(d.sections), JSON.stringify(d.seo), JSON.stringify(d.tracking), now, publishedAt, id]
    );
    const updated = (await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ?", [id])).rows[0];
    return jsonResponse(formatLandingPage(updated as Record<string, unknown>));
  });

  router.post("/api/admin/landing-pages/:id/duplicate", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "landing_pages.create");
    if (guard instanceof Response) return guard;
    const src = (await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ?", [rc.params.id])).rows[0];
    if (!src) return jsonResponse({ error: "Landing page not found." }, 404);
    const id = newId();
    const now = nowIso();
    const slug = `${String(src.slug)}-copy-${generateShortHex(2)}`;
    await queryDb(
      rc.env,
      `INSERT INTO landing_pages (id, title, slug, product_id, template, status, campaign_name, sections, seo, tracking, created_by, created_at, updated_at, published_at)
       VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [id, `${String(src.title)} (Copy)`, slug, String(src.product_id), String(src.template), src.campaign_name ? String(src.campaign_name) : "", String(src.sections), String(src.seo), String(src.tracking), rc.authUser?.id || null, now, now]
    );
    const created = (await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ?", [id])).rows[0];
    return jsonResponse(formatLandingPage(created as Record<string, unknown>), 201);
  });

  router.patch("/api/admin/landing-pages/:id/status", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "landing_pages.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const status = b.status === "published" ? "published" : b.status === "unpublished" ? "unpublished" : "draft";
    const now = nowIso();
    await queryDb(rc.env, "UPDATE landing_pages SET status = ?, published_at = CASE WHEN ? = 'published' AND published_at IS NULL THEN ? ELSE published_at END, updated_at = ? WHERE id = ?", [status, status, now, now, rc.params.id]);
    const updated = (await queryDb(rc.env, "SELECT * FROM landing_pages WHERE id = ?", [rc.params.id])).rows[0];
    return updated ? jsonResponse(formatLandingPage(updated as Record<string, unknown>)) : jsonResponse({ error: "Not found." }, 404);
  });

  router.delete("/api/admin/landing-pages/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "landing_pages.delete");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "DELETE FROM landing_pages WHERE id = ?", [rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.get("/api/admin/tracking-settings", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "tracking.view");
    if (guard instanceof Response) return guard;
    return jsonResponse(await getAdminTrackingSettingsEdge(rc.env));
  });

  router.put("/api/admin/tracking-settings", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "tracking.edit");
    if (guard instanceof Response) return guard;
    const parsed = trackingSettingsSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid tracking settings." }, 400);
    const d = parsed.data;
    if (d.pixel_id && !/^\d{6,24}$/.test(d.pixel_id)) return jsonResponse({ error: "Meta Pixel ID must contain 6 to 24 digits." }, 400);
    const existing = await getRawTrackingSettingsEdge(rc.env);
    let tokenEnc: string | null = existing?.capi_access_token_enc || null;
    if (d.clear_capi_token) tokenEnc = null;
    else if (d.capi_access_token?.trim()) {
      if (!isEncryptionConfiguredEdge(rc.env)) return jsonResponse({ error: "CREDENTIAL_ENCRYPTION_KEY is not configured." }, 503);
      tokenEnc = await encryptSecretEdge(d.capi_access_token.trim(), rc.env);
    }
    await queryDb(
      rc.env,
      `INSERT INTO tracking_settings (id, enabled, pixel_id, capi_access_token_enc, test_event_code, ga_measurement_id, gtm_container_id, updated_at)
       VALUES ('default', ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, pixel_id = excluded.pixel_id, capi_access_token_enc = excluded.capi_access_token_enc,
       test_event_code = excluded.test_event_code, ga_measurement_id = excluded.ga_measurement_id, gtm_container_id = excluded.gtm_container_id, updated_at = excluded.updated_at`,
      [d.enabled ? 1 : 0, d.pixel_id || null, tokenEnc, d.test_event_code || null, d.ga_measurement_id || null, d.gtm_container_id || null, nowIso()]
    );
    return jsonResponse(await getAdminTrackingSettingsEdge(rc.env));
  });

  router.post("/api/admin/tracking-settings/test", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "tracking.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const row = await getRawTrackingSettingsEdge(rc.env);
    if (!row?.pixel_id) return jsonResponse({ error: "Save a valid Meta Pixel ID before running a test." }, 400);
    if (!row.capi_access_token_enc) return jsonResponse({ error: "Save a Meta Conversion API access token before running a server test." }, 400);
    if (!isEncryptionConfiguredEdge(rc.env)) return jsonResponse({ error: "CREDENTIAL_ENCRYPTION_KEY is not configured." }, 503);
    const res = await sendMetaCapiEventEdge(rc.env, {
      eventName: "PageView",
      eventId: `test_${Date.now()}_${generateShortHex(3)}`,
      eventSourceUrl: typeof b.url === "string" ? b.url.slice(0, 500) : undefined,
      clientIp: extractClientIp(rc.request),
      userAgent: rc.request.headers.get("user-agent") || "",
      forceTestCode: (typeof b.test_event_code === "string" ? b.test_event_code.trim() : "") || row.test_event_code || "TEST",
    });
    return jsonResponse(res);
  });

  router.get("/api/admin/landing-analytics", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "landing_pages.view", "reports.view");
    if (guard instanceof Response) return guard;
    const fromParam = (rc.url.searchParams.get("from") || "").trim();
    const toParam = (rc.url.searchParams.get("to") || "").trim();
    const groupParam = (rc.url.searchParams.get("group") || "daily").toLowerCase();
    const lpIdFilter = (rc.url.searchParams.get("landing_page_id") || "").trim();
    const now = new Date();
    const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : new Date(now.getTime() - 29 * 86400000).toISOString().slice(0, 10);
    const toDate = /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : now.toISOString().slice(0, 10);
    const fromIso = `${fromDate}T00:00:00.000Z`;
    const toIso = `${toDate}T23:59:59.999Z`;
    const group: "daily" | "weekly" | "monthly" = groupParam === "weekly" ? "weekly" : groupParam === "monthly" ? "monthly" : "daily";

    const [pagesRes, eventsRes, ordersRes] = await Promise.all([
      queryDb(rc.env, "SELECT id, title, slug, campaign_name, status, product_id FROM landing_pages ORDER BY created_at DESC"),
      lpIdFilter
        ? queryDb(rc.env, "SELECT event_name, landing_page_id, visitor_id, traffic_source, utm_campaign, value, created_at FROM tracking_events WHERE created_at >= ? AND created_at <= ? AND landing_page_id = ?", [fromIso, toIso, lpIdFilter])
        : queryDb(rc.env, "SELECT event_name, landing_page_id, visitor_id, traffic_source, utm_campaign, value, created_at FROM tracking_events WHERE created_at >= ? AND created_at <= ?", [fromIso, toIso]),
      lpIdFilter
        ? queryDb(rc.env, "SELECT id, landing_page_id, source_type, traffic_source, utm_campaign, order_status, total, created_at FROM orders WHERE trashed_at IS NULL AND created_at >= ? AND created_at <= ? AND landing_page_id = ?", [fromIso, toIso, lpIdFilter])
        : queryDb(rc.env, "SELECT id, landing_page_id, source_type, traffic_source, utm_campaign, order_status, total, created_at FROM orders WHERE trashed_at IS NULL AND created_at >= ? AND created_at <= ?", [fromIso, toIso]),
    ]);

    const bucketKey = (iso: string) => {
      const d = iso.slice(0, 10);
      if (group === "monthly") return d.slice(0, 7);
      if (group === "weekly") {
        const dt = new Date(`${d}T00:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
        return dt.toISOString().slice(0, 10);
      }
      return d;
    };

    const visitors = new Set<string>();
    let pageViews = 0, productViews = 0, addToCart = 0, initiateCheckout = 0, addPaymentInfo = 0;
    const seriesMap = new Map<string, { period: string; views: number; orders: number; revenue: number }>();
    const sourceMap = new Map<string, { source: string; views: number; orders: number; revenue: number }>();

    for (const ev of eventsRes.rows) {
      const name = String(ev.event_name);
      if (ev.visitor_id) visitors.add(String(ev.visitor_id));
      if (name === "page_view") {
        pageViews += 1;
        const bk = bucketKey(String(ev.created_at));
        const s = seriesMap.get(bk) || { period: bk, views: 0, orders: 0, revenue: 0 };
        s.views += 1;
        seriesMap.set(bk, s);
        const src = String(ev.traffic_source || "Direct Traffic");
        const sm = sourceMap.get(src) || { source: src, views: 0, orders: 0, revenue: 0 };
        sm.views += 1;
        sourceMap.set(src, sm);
      } else if (name === "product_view") productViews += 1;
      else if (name === "add_to_cart") addToCart += 1;
      else if (name === "initiate_checkout") initiateCheckout += 1;
      else if (name === "add_payment_info") addPaymentInfo += 1;
    }

    let totalOrders = 0, totalRevenue = 0;
    for (const o of ordersRes.rows) {
      if (String(o.order_status) === "cancelled") continue;
      const val = toNum(o.total, 0);
      totalOrders += 1;
      totalRevenue += val;
      const bk = bucketKey(String(o.created_at));
      const s = seriesMap.get(bk) || { period: bk, views: 0, orders: 0, revenue: 0 };
      s.orders += 1;
      s.revenue += val;
      seriesMap.set(bk, s);
      const src = String(o.traffic_source || "Direct Traffic");
      const sm = sourceMap.get(src) || { source: src, views: 0, orders: 0, revenue: 0 };
      sm.orders += 1;
      sm.revenue += val;
      sourceMap.set(src, sm);
    }

    return jsonResponse({
      range: { from: fromDate, to: toDate, group },
      summary: {
        views: pageViews,
        visitors: visitors.size,
        product_views: productViews,
        add_to_cart: addToCart,
        initiate_checkout: initiateCheckout,
        add_payment_info: addPaymentInfo,
        orders: totalOrders,
        revenue: totalRevenue,
        conversion_rate: pageViews > 0 ? Number(((totalOrders / pageViews) * 100).toFixed(2)) : 0,
      },
      pages: pagesRes.rows.map((r) => ({ id: String(r.id), title: String(r.title), slug: String(r.slug), campaign_name: r.campaign_name ? String(r.campaign_name) : "", status: String(r.status) })),
      series: Array.from(seriesMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
      sources: Array.from(sourceMap.values()).sort((a, b) => b.revenue - a.revenue || b.views - a.views),
    });
  });
}
