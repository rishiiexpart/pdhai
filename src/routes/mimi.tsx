import { createFileRoute } from "@tanstack/react-router";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useRef, useState } from "react";
import { CharacterAvatar } from "@/components/ai/CharacterAvatar";

export const Route = createFileRoute("/mimi")({
  head: () => ({
    meta: [
      { title: "Mimi — AI Assistant for your site" },
      { name: "description", content: "Chat with Mimi, an AI assistant you can fit into any website or app." },
      { property: "og:title", content: "Mimi — AI Assistant for your site" },
      { property: "og:description", content: "Chat with Mimi, an AI assistant you can fit into any website or app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const SUGGESTIONS = ["What can you help me with?", "Write a welcome message for my site", "Explain AI in simple words"];

function Index() {
  const [input, setInput] = useState("");
  const { messages, sendMessage, status, stop, error } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const busy = status === "submitted" || status === "streaming";
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    sendMessage({ text: t });
    setInput("");
  };

  return (
    <main className="bg-glow flex min-h-dvh flex-col bg-background">
      <header className="mx-auto flex w-full max-w-2xl items-center gap-3 px-5 pt-6">
        <span className="grid size-10 place-items-center rounded-full bg-primary font-display text-lg text-primary-foreground shadow-soft">
          M
        </span>
        <div>
          <h1 className="font-display text-xl font-semibold leading-tight">Mimi</h1>
          <p className="text-xs text-muted-foreground">AI assistant · powered by OpenRouter</p>
        </div>
      </header>

      <section className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-5 py-6">
        {messages.length === 0 && (
          <div className="pt-10 text-center">
            <h2 className="font-display text-3xl font-semibold sm:text-4xl">How can I help today?</h2>
            <p className="mt-2 text-sm text-muted-foreground">Ask anything — answers stream in live.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-full border border-border bg-card px-4 py-2 text-sm transition-colors hover:border-accent hover:bg-secondary"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => {
          const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
          const mine = m.role === "user";
          return (
            <div key={m.id} className={mine ? "flex justify-end" : "flex justify-start"}>
              <div
                className={
                  mine
                    ? "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-3 text-sm text-primary-foreground"
                    : "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-border bg-card px-4 py-3 text-sm leading-relaxed shadow-soft"
                }
              >
                {text || <span className="mimi-live-thinking"><CharacterAvatar character="mimi" className="mimi-live-avatar" /><span><b>Mimi is thinking</b><i><em /><em /><em /></i></span></span>}
              </div>
            </div>
          );
        })}
        {status === "submitted" && messages.at(-1)?.role === "user" && (
          <div className="mimi-live-thinking mimi-live-thinking-row"><CharacterAvatar character="mimi" className="mimi-live-avatar" /><span><b>Mimi is thinking</b><i><em /><em /><em /></i></span></div>
        )}
        {error && (
          <p className="rounded-xl border border-destructive/40 bg-card px-4 py-3 text-sm text-destructive">
            {error.message || "Something went wrong. Please try again."}
          </p>
        )}
        <div ref={endRef} />
      </section>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="sticky bottom-0 mx-auto w-full max-w-2xl px-5 pb-5"
      >
        <div className="flex items-end gap-2 rounded-2xl border border-border bg-card p-2 shadow-soft">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            placeholder="Message Mimi…"
            aria-label="Message"
            className="max-h-40 flex-1 resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground"
          />
          {busy ? (
            <button type="button" onClick={stop} className="rounded-xl bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground">
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground transition-opacity disabled:opacity-40"
            >
              Send
            </button>
          )}
        </div>
      </form>
    </main>
  );
}
