import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath, URL } from "node:url";

function devApiMiddleware(): Plugin {
  return {
    name: "dev-api-middleware",
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), "");
      server.middlewares.use(async (req, res, next) => {
        const pathname = (req.url || "").split("?")[0];

        if (pathname === "/api/ask" && req.method === "POST") {
          try {
            const { default: handler } = await import("./api/ask.ts");
            let body = "";
            req.on("data", (chunk) => { body += chunk; });
            req.on("end", async () => {
              try {
                (req as typeof req & { body?: unknown }).body = body ? JSON.parse(body) : {};
              } catch {
                (req as typeof req & { body?: unknown }).body = {};
              }
              try {
                await handler(req, res);
              } catch (error) {
                console.error("Mimi dev API handler error:", error);
                if (!res.headersSent) res.statusCode = 500;
                if (!res.writableEnded) res.end("Internal Server Error");
              }
            });
            return;
          } catch (error) {
            console.error("Mimi dev API import error:", error);
            res.statusCode = 500;
            res.end("Internal Server Error");
            return;
          }
        }

        if (pathname === "/api/auth/config" && req.method === "GET") {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({
            url: env.VITE_SUPABASE_URL || "",
            publishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY || "",
          }));
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    devApiMiddleware(),
    tanstackRouter({ target: "react", autoCodeSplitting: false }),
    tsconfigPaths(),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
