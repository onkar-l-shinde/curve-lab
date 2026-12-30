import type { NextConfig } from "next";

// Production: a static export served by FastAPI on the same origin.
// Development: `next dev` proxies /api to the local FastAPI process.
const dev = process.env.NODE_ENV === "development";
const config: NextConfig = {
  trailingSlash: true,
  reactStrictMode: true,
  ...(dev
    ? { skipTrailingSlashRedirect: true, rewrites: async () => [{ source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*" }] }
    : { output: "export" as const }),
};
export default config;
