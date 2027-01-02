import { jsonResponse } from "../edge/auth.ts";
import { EdgeHttpError } from "../edge/crypto.ts";
import { slugifyLanding } from "../lib/landingPages.ts";
import {
  attachAuth,
  parseJson,
  queryDb,
  verifyCookieMutationOrigin,
  WorkerRouter,
  type ExecutionContextLike,
  type WorkerEnv,
} from "./env.ts";
import { escapeHtmlEdge } from "./meta-capi-edge.ts";
import { registerAuthRoutes } from "./routes/auth.ts";
import { registerStorefrontRoutes } from "./routes/storefront.ts";
import { handleUploadServe, registerAdminCatalogRoutes } from "./routes/admin-catalog.ts";
import { registerAdminRbacRoutes } from "./routes/admin-rbac.ts";
import { registerInventoryAuditRoutes } from "./routes/inventory-audit.ts";

const router = new WorkerRouter();
registerAuthRoutes(router);
registerInventoryAuditRoutes(router);
registerStorefrontRoutes(router);
registerAdminCatalogRoutes(router);
registerAdminRbacRoutes(router);

async function serveLandingWithMeta(request: Request, env: WorkerEnv, url: URL, rawSlug: string): Promise<Response> {
  if (!env.ASSETS) return new Response("Not found", { status: 404 });
  const assetReq = new Request(new URL("/index.html", url), { method: "GET", headers: request.headers });
  const baseRes = await env.ASSETS.fetch(assetReq);
  if (!baseRes.ok) return baseRes;

  try {
    const slug = slugifyLanding(rawSlug);
    const lpRes = await queryDb(
      env,
      "SELECT title, slug, seo FROM landing_pages WHERE slug = ? AND status = 'published' LIMIT 1",
      [slug]
    );
    if (!lpRes.rows[0]) return baseRes;
    const row = lpRes.rows[0] as Record<string, unknown>;
    const seo = parseJson<Record<string, unknown>>(row.seo, {});
    const title = String(seo.meta_title || seo.og_title || row.title || "Prime Cart").slice(0, 160);
    const description = String(seo.meta_description || seo.og_description || "Shop smart with Prime Cart.").slice(0, 300);
    const ogImage = typeof seo.og_image === "string" && /^https?:\/\//.test(seo.og_image) ? seo.og_image : "";
    const metaTags = [
      `<title>${escapeHtmlEdge(title)}</title>`,
      `<meta name="description" content="${escapeHtmlEdge(description)}" />`,
      `<meta property="og:title" content="${escapeHtmlEdge(String(seo.og_title || title))}" />`,
      `<meta property="og:description" content="${escapeHtmlEdge(String(seo.og_description || description))}" />`,
      ogImage ? `<meta property="og:image" content="${escapeHtmlEdge(ogImage)}" />` : "",
    ]
      .filter(Boolean)
      .join("\n    ");
    const html = (await baseRes.text()).replace(/<title>[^<]*<\/title>/i, metaTags);
    return new Response(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
    });
  } catch {
    return baseRes;
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx?: ExecutionContextLike): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // 1. Uploaded images stored in Cloudflare R2
    if (pathname.startsWith("/uploads/")) {
      const filename = pathname.slice("/uploads/".length);
      try {
        return await handleUploadServe(env, filename);
      } catch (err) {
        if (err instanceof EdgeHttpError) return jsonResponse({ error: err.message }, err.statusCode);
        return new Response("Not found", { status: 404 });
      }
    }

    // 2. REST API routes
    if (pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204 });
      }
      if (!verifyCookieMutationOrigin(request, url)) {
        return jsonResponse({ error: "Cross-origin request rejected." }, 403);
      }

      const matched = router.match(request.method, pathname);
      if (!matched) {
        if (router.hasPath(pathname)) {
          return jsonResponse({ error: "Method not allowed." }, 405);
        }
        return jsonResponse({ error: "API route not found." }, 404);
      }

      try {
        const { user, token } = await attachAuth(request, env);
        return await matched.handler({
          request,
          env,
          ctx,
          url,
          params: matched.params,
          authUser: user,
          sessionToken: token,
        });
      } catch (err) {
        if (err instanceof EdgeHttpError) {
          return jsonResponse({ error: err.message }, err.statusCode);
        }
        const msg = err instanceof Error ? err.message : "";
        if (msg.includes("TURSO_DATABASE_URL is required")) {
          return jsonResponse(
            { error: "Database is not configured on this Cloudflare Worker yet. Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Worker Variables & Secrets." },
            503
          );
        }
        console.error("Worker API error:", pathname, msg || "unknown");
        return jsonResponse({ error: "Server error. Please try again." }, 500);
      }
    }

    // 3. Dynamic OG meta tags for published landing pages
    if (pathname.startsWith("/landing/") && request.method === "GET") {
      const slug = pathname.slice("/landing/".length).split("/")[0] || "";
      if (slug) return serveLandingWithMeta(request, env, url, slug);
    }

    // 4. Static React SPA assets & client-side route fallback
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
};
