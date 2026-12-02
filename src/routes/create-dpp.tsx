import { createFileRoute } from "@tanstack/react-router";
import { DppApp } from "@/components/dpp/DppApp";

export const Route = createFileRoute("/create-dpp")({
  head: () => ({
    meta: [
      { title: "Create Custom DPP — PadhAI" },
      { name: "description", content: "Upload a PDF or photos and let Mimi turn them into a timed, step-by-step practice DPP with analysis." },
      { property: "og:title", content: "Create Custom DPP — PadhAI" },
      { property: "og:description", content: "Create and revisit saved practice papers with Mimi’s questions, solutions and timed practice." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
    ],
  }),
  component: DppApp,
});
