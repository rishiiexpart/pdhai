import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "PadhAI — Boards, JEE & NEET with Mimi AI Teacher" },
      { name: "description", content: "Practice PYQs, read notes and ask Mimi, your AI teacher, any doubt in Hinglish or English." },
      { property: "og:title", content: "PadhAI — Boards, JEE & NEET with Mimi AI Teacher" },
      { property: "og:description", content: "Practice PYQs, read notes and ask Mimi, your AI teacher, any doubt in Hinglish or English." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return <iframe src="/padhai.html" title="PadhAI" className="fixed inset-0 h-dvh w-full border-0" />;
}
