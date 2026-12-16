import type { NextConfig } from "next";

// Fighter model files are large and rarely change. Let browsers and CDNs keep them for a week;
// the app also stores them in Cache Storage (versioned in fighterAnimationManifest.ts).
const MODEL_CACHE_SECONDS = 60 * 60 * 24 * 7;

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // The offline worker must always be fetched fresh, or app updates would wait on it.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/models/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: `public, max-age=${MODEL_CACHE_SECONDS}, stale-while-revalidate=${MODEL_CACHE_SECONDS}`,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
