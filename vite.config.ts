import { defineConfig, loadEnv, type Plugin } from "vite";
import type { NextHandleFunction } from "connect";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath, URL } from "node:url";

function createApiMiddleware(env: Record<string, string>): NextHandleFunction {
  return async (req, res, next) => {
    const pathname = (req.url || "").split("?")[0];
    const isApiPath = pathname === "/api/ask" || pathname === "/api/auth/config";

    if (req.method === "OPTIONS" && isApiPath) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.statusCode = 204;
      res.end();
      return;
    }

    if (pathname === "/api/ask" && req.method === "POST") {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Vary", "Origin");
      try {
        const { default: handler } = await import("./api/ask.ts");
        let body = "";
        req.on("data", (chunk: Buffer | string) => { body += chunk.toString(); });
        req.on("end", async () => {
          try {
            (req as typeof req & { body?: unknown }).body = body ? JSON.parse(body) : {};
          } catch {
            (req as typeof req & { body?: unknown }).body = {};
          }
          try {
            await handler(req, res);
          } catch (error) {
            console.error("Mimi API handler error:", error);
            if (!res.headersSent) res.statusCode = 500;
            if (!res.writableEnded) res.end("Internal Server Error");
          }
        });
        return;
      } catch (error) {
        console.error("Mimi API import error:", error);
        res.statusCode = 500;
        res.end("Internal Server Error");
        return;
      }
    }

    if (pathname === "/api/auth/config" && req.method === "GET") {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({
        url: env["VITE_SUPABASE_URL"] || "",
        publishableKey: env["VITE_SUPABASE_PUBLISHABLE_KEY"] || "",
      }));
      return;
    }

    next();
  };
}

function apiMiddleware(): Plugin {
  return {
    name: "padhai-api-middleware",
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), "");
      server.middlewares.use(createApiMiddleware(env));
    },
    configurePreviewServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), "");
      server.middlewares.use(createApiMiddleware(env));
    },
  };
}

export default defineConfig({
  plugins: [
    apiMiddleware(),
    tanstackRouter({ target: "react", autoCodeSplitting: false }),
    tsconfigPaths(),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
