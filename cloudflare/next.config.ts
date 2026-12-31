// Reference Next.js configuration tailored for @opennextjs/cloudflare.
// Keeps @libsql/client external so OpenNext resolves the workerd/web HTTP export cleanly.

const nextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["@libsql/client"],
};

export default nextConfig;
