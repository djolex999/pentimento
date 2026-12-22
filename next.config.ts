import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Without this, opening the dev server at http://127.0.0.1:3000 (instead of
  // localhost) blocks the dev scripts and HMR socket, and the page hangs on
  // "Loading editor…". Add your LAN hostname here to test from another device.
  // The npm scripts bind to localhost, so either case also needs `npx next dev -H <host>`.
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
