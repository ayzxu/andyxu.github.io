/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(), 
  ],
  base: "/",
  build: {
    // read by copy-404.js to start the campus's code early on /cmu and
    // /derby (then deleted, so it isn't published)
    manifest: true,
  },
  test: {
    // Some suites (physics sims, chess) run for seconds; on a busy CI runner
    // vitest's 5 s default can time them out and block a deploy.
    testTimeout: 30000,
  },
});
