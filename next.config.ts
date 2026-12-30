import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Local prototype: no "X-Powered-By" header, nothing extra exposed.
  poweredByHeader: false,
  // This folder is the workspace root. Pinning it stops Next.js from guessing
  // a parent folder when another package-lock.json exists higher up.
  outputFileTracingRoot: import.meta.dirname,
  // Read from disk by the vocabulary counts, so hosted builds must ship them.
  outputFileTracingIncludes: { "/": ["./public/models/*.json"], "/about": ["./public/models/*.json"] },
  // `npm run phone -- --dev` serves the dev server to phones on the local network
  // (private address ranges only).
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*"],
};

export default nextConfig;
