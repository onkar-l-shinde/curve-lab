import type { NextConfig } from "next";

// Production: a static export. FastAPI serves it locally; scripts/build_site.py sets NEXT_PUBLIC_BROWSER for the hosted copy, which has no server.
// Development: `next dev` proxies /api to the local FastAPI process.
const dev = process.env.NODE_ENV === "development";
const config: NextConfig = {
  trailingSlash: true,
  reactStrictMode: true,
  ...(dev
    ? { skipTrailingSlashRedirect: true, rewrites: async () => [{ source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*" }] }
    : { output: "export" as const, ...(process.env.NEXT_PUBLIC_BROWSER ? { distDir: "out-browser" } : {}) }),
};
export default config;
