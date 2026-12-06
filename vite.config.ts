import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath, URL } from "node:url";

// A single-page site: React, Tailwind and TanStack Router, whose plugin keeps
// src/routeTree.gen.ts in step with the files in src/routes.
export default defineConfig({
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: false }), tsconfigPaths(), react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
