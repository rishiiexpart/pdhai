import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CharacterAvatar } from "@/components/ai/CharacterAvatar";

type ChatMessage = { id: string; role: "user" | "assistant"; text: string };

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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sequenceRef = useRef(0);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  };

  const send = async (value: string) => {
    const text = value.trim();
    if (!text || busy) return;

    const id = String(++sequenceRef.current);
    const history = [...messages, { id, role: "user" as const, text }];
    const assistantId = id + "-assistant";
    setMessages([...history, { id: assistantId, role: "assistant", text: "" }]);
    setInput("");
    setError("");
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      // Mimi's provider keys are Supabase Edge Function secrets, not Vercel process.env.
      // Call the deployed Supabase function directly so the request reaches those secrets.
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      if (!supabaseUrl || !publishableKey) {
        throw new Error("PadhAI ka Supabase connection missing hai. Lovable Cloud mein Supabase reconnect karo.");
      }
      const response = await fetch(`${supabaseUrl.replace(/\\/+$/, "")}/functions/v1/ask`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/plain",
          apikey: publishableKey,
        },
        body: JSON.stringify({
          messages: history.map(({ role, text: content }) => ({ role, content })),
          lang: "hinglish",
          mode: "chat",
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const detail = (await response.text()).trim();
        throw new Error(detail || "Mimi abhi reply nahi kar pa rahi. Thodi der baad try karo.");
      }
      if (!response.body) throw new Error("Mimi ka response stream nahi mila. Please try again.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        answer += decoder.decode(chunk, { stream: true });
        setMessages(current => current.map(message =>
          message.id === assistantId ? { ...message, text: answer } : message
        ));
      }
      answer += decoder.decode();
      setMessages(current => current.map(message =>
        message.id === assistantId ? { ...message, text: answer || "Mimi ko is baar response nahi mila. Please try again." } : message
      ));
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return;
      const message = cause instanceof Error ? cause.message : "Something went wrong. Please try again.";
      setError(message);
      setMessages(current => current.filter(item => item.id !== assistantId || item.text));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
  };

  return (
    <main className="bg-glow flex min-h-dvh flex-col bg-background">
      <header className="mx-auto flex w-full max-w-2xl items-center gap-3 px-5 pt-6">
        <span className="grid size-10 place-items-center rounded-full bg-primary font-display text-lg text-primary-foreground shadow-soft">
          M
        </span>
        <div>
          <h1 className="font-display text-xl font-semibold leading-tight">Mimi</h1>
          <p className="text-xs text-muted-foreground">AI assistant · powered by PadhAI</p>
        </div>
      </header>

      <section className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-5 py-6">
        {messages.length === 0 && (
          <div className="pt-10 text-center">
            <h2 className="font-display text-3xl font-semibold sm:text-4xl">How can I help today?</h2>
            <p className="mt-2 text-sm text-muted-foreground">Ask anything — answers stream in live.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map(s => (
                <button key={s} onClick={() => void send(s)} className="rounded-full border border-border bg-card px-4 py-2 text-sm transition-colors hover:border-accent hover:bg-secondary">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map(message => (
          <div key={message.id} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={message.role === "user"
              ? "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-3 text-sm text-primary-foreground"
              : "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-border bg-card px-4 py-3 text-sm leading-relaxed shadow-soft"
            }>
              {message.text || (busy && message.role === "assistant"
                ? <span className="mimi-live-thinking"><CharacterAvatar character="mimi" className="mimi-live-avatar" /><span><b>Mimi is thinking</b><i><em /><em /><em /></i></span></span>
                : null)}
            </div>
          </div>
        ))}
        {error && (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-card px-4 py-3 text-sm text-destructive">{error}</p>
        )}
        <div ref={endRef} />
      </section>

      <form onSubmit={event => { event.preventDefault(); void send(input); }} className="sticky bottom-0 mx-auto w-full max-w-2xl px-5 pb-5">
        <div className="flex items-end gap-2 rounded-2xl border border-border bg-card p-2 shadow-soft">
          <textarea
            value={input}
            onChange={event => setInput(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(input);
              }
            }}
            rows={1}
            placeholder="Message Mimi…"
            aria-label="Message"
            className="max-h-40 flex-1 resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground"
          />
          {busy ? (
            <button type="button" onClick={stop} className="rounded-xl bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground">Stop</button>
          ) : (
            <button type="submit" disabled={!input.trim()} className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground transition-opacity disabled:opacity-40">Send</button>
          )}
        </div>
      </form>
    </main>
  );
}
