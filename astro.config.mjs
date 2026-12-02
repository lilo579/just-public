import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  // Local `astro dev` only: allow Host-header tenant simulation (e.g. ba-catalog.local.test).
  // Not a Cloudflare Worker runtime setting; production hosts use real Host / bindings.
  server: {
    allowedHosts: true,
  },
  // passthrough: avoid bundling sharp into the Worker (nodejs_compat not enabled in Slice 1).
  adapter: cloudflare({ imageService: "passthrough" }),

  vite: {
    server: {
      // Keep in sync with top-level server.allowedHosts for local Host simulation.
      allowedHosts: true,
    },
  },
});
