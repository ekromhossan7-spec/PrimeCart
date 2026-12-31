// Reference OpenNext Cloudflare configuration for the Next.js migration target.
// Copy to project root once Next.js App Router cutover begins.
// Requires: npm install @opennextjs/cloudflare wrangler

export default {
  default: {
    override: {
      wrapper: "cloudflare-node",
      converter: "edge",
      proxyExternalRequest: "fetch",
      incrementalCache: "dummy",
      tagCache: "dummy",
      queue: "dummy",
    },
  },
  middleware: {
    external: true,
    override: {
      wrapper: "cloudflare-edge",
      converter: "edge",
      proxyExternalRequest: "fetch",
    },
  },
};
