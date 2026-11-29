import type { NextConfig } from "next";

// Static export: the simulator runs in the browser, so the site is plain files
// that Cloudflare serves as Workers static assets.
const nextConfig: NextConfig = {
  output: "export",
};

export default nextConfig;
