import { createFileRoute } from "@tanstack/react-router";
import { DppApp } from "@/components/dpp/DppApp";

export const Route = createFileRoute("/create-dpp")({
  head: () => ({
    meta: [
      { title: "Create Custom DPP — PadhAI" },
      { name: "description", content: "Upload a PDF or photos and let Mimi turn them into a timed, step-by-step practice DPP with analysis." },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
    ],
  }),
  component: DppApp,
});
