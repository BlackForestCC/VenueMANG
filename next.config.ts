import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  outputFileTracingIncludes: {
    "/**": ["./data/**"],
  },
  experimental: {
    serverActions: {
      // The preview proxy forwards requests with its own host header, so the
      // origin that the browser sends must be allow-listed for form actions.
      allowedOrigins: [
        "localhost:3000",
        "*.freebuff.site",
        "*.agent37.app",
        "*.e2b.app",
        ...(process.env.PREVIEW_ORIGIN ? [process.env.PREVIEW_ORIGIN] : []),
      ],
    },
  },
};

export default nextConfig;
