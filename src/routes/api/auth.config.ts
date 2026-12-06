import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/config")({
  server: {
    handlers: {
      GET: async () => {
        const url = process.env["SUPABASE_URL"];
        const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!url || !publishableKey || publishableKey.startsWith("sb_secret_")) {
          return Response.json({ error: "Student sign-in is not configured yet." }, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
        return Response.json({ url, publishableKey }, { headers: { "Cache-Control": "public, max-age=300" } });
      },
    },
  },
});
