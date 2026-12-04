import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import type { OwnerStatus } from "@/lib/owner/status";

/**
 * Owner-only diagnostics. Completely isolated from the student app: it shares no state,
 * no styling and no route with `public/padhai.html`, and it renders only masked key
 * fingerprints.
 *
 * A PIN kept in localStorage is a convenience for reopening this page, never the
 * authority — the server re-checks every request, so editing localStorage cannot grant
 * access.
 */

const PIN_STORAGE_KEY = "padhai-owner-pin";

type NotesDraft = { id: string; exam: string; subject: string; chapter: string; language: string; content_version: number; content: { title?: string; overview?: string; sections?: { heading: string; explanation: string }[] } };
type StatusResponse =
  | { ok: true; status: OwnerStatus }
  | { ok: false; error?: string; locked?: boolean; attemptsLeft?: number };

export const Route = createFileRoute("/owner")({
  head: () => ({
    meta: [
      { title: "Owner diagnostics — PadhAI" },
      { name: "description", content: "Protected PadhAI owner diagnostics for Mimi provider health and failover activity." },
      { property: "og:title", content: "Owner diagnostics — PadhAI" },
      { property: "og:description", content: "Protected PadhAI owner diagnostics for Mimi provider health and failover activity." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: OwnerPage,
});

function Dot({ ok }: { ok: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-2.5 flex-shrink-0 rounded-full ${ok ? "bg-emerald-400" : "bg-rose-500"}`}
    />
  );
}

function OwnerPage() {
  const [pin, setPin] = useState("");
  const [status, setStatus] = useState<OwnerStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(true);
  const [drafts, setDrafts] = useState<NotesDraft[]>([]);
  const [notesMessage, setNotesMessage] = useState("");
  const [notesBusy, setNotesBusy] = useState(false);
  const [noteExam, setNoteExam] = useState("JEE Main");
  const [noteClass, setNoteClass] = useState("12");
  const [noteStream, setNoteStream] = useState("Science");
  const [noteSubject, setNoteSubject] = useState("Physics");
  const [noteChapter, setNoteChapter] = useState("");

  const load = useCallback(
    async (candidate: string, action?: "ping") => {
      setBusy(true);
      setError("");
      try {
        const response = await fetch("/api/owner/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: candidate, action }),
        });
        const data = (await response.json()) as StatusResponse;
        if (!data.ok) {
          setStatus(null);
          setError(data.error ?? "Could not open the owner panel.");
          return;
        }
        setStatus(data.status);
        try {
          const queueResponse = await fetch("/api/owner/notes/review-queue", { credentials: "same-origin" });
          const queueData = await queueResponse.json();
          if (queueData.ok) setDrafts(queueData.drafts as NotesDraft[]);
          else setNotesMessage(queueData.error || "Notes review queue is unavailable. Check OWNER_SESSION_SECRET.");
        } catch {
          setNotesMessage("Could not load the Notes review queue.");
        }
        if (remember) localStorage.setItem(PIN_STORAGE_KEY, candidate);
      } catch {
        setError("Could not reach the diagnostics endpoint. Please try again.");
      } finally {
        setBusy(false);
      }
    },
    [remember],
  );

  // Reopen silently on a device where the PIN was remembered.
  useEffect(() => {
    const saved = localStorage.getItem(PIN_STORAGE_KEY);
    if (!saved) return;
    setPin(saved);
    void load(saved);
  }, [load]);

  function signOut() {
    localStorage.removeItem(PIN_STORAGE_KEY);
    setPin("");
    setStatus(null);
    setError("");
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-10 text-slate-100">
      <div className="mx-auto w-full max-w-3xl">
        <header className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight">Owner diagnostics</h1>
          <p className="mt-1 text-sm text-slate-400">
            Private health view for the AI keys. Not linked from the student app.
          </p>
        </header>

        {!status ? (
          <form
            className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6"
            onSubmit={(event) => {
              event.preventDefault();
              void load(pin);
            }}
          >
            <label className="block text-sm font-medium text-slate-200" htmlFor="owner-pin">
              Enter Owner PIN
            </label>
            <input
              id="owner-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-lg tracking-[0.4em] outline-none focus:border-blue-500"
              placeholder="••••"
            />
            <label className="mt-4 flex items-center gap-2 text-sm text-slate-400">
              <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
              Remember this PIN on this device
            </label>
            {error ? <p className="mt-3 text-sm text-rose-400">{error}</p> : null}
            <button
              type="submit"
              disabled={busy || pin.trim().length === 0}
              className="mt-5 w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              {busy ? "Checking…" : "Unlock panel"}
            </button>
          </form>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void load(pin)}
                disabled={busy}
                className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {busy ? "Refreshing…" : "Refresh"}
              </button>
              <button
                type="button"
                onClick={() => void load(pin, "ping")}
                disabled={busy}
                className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {busy ? "Testing…" : "Test All Keys"}
              </button>
              <button
                type="button"
                onClick={signOut}
                className="ml-auto rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800"
              >
                Sign out
              </button>
            </div>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Live key status</h2>
              <ul className="mt-3 divide-y divide-slate-800">
                {status.keys.map((key) => (
                  <li key={key.envName} className="flex items-center gap-3 py-3">
                    <Dot ok={key.configured} />
                    <span className="font-medium">{key.label}</span>
                    <code className="rounded bg-slate-950 px-2 py-0.5 text-xs text-slate-400">{key.envName}</code>
                    <span className="ml-auto text-xs text-slate-400">
                      {key.configured ? key.fingerprint : "not set"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Rotation order</h2>
              <ol className="mt-3 space-y-2 text-sm">
                {status.rotation.map((slot, index) => (
                  <li key={`${slot.label}-${index}`} className="flex items-center gap-2">
                    <span className="w-5 text-slate-500">{index + 1}.</span>
                    <span className="font-medium">{slot.label}</span>
                    <span className="text-xs text-slate-500">{slot.fingerprint}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs text-slate-500">
                OpenRouter is tried first, then Gemini #1, #2 and #3. A key that returns 401/403 is
                skipped for the rest of the process; a 429 or 402 puts it in a short cooldown.
              </p>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Failover</h2>
              <p className="mt-3 text-sm">{status.lastSwitch}</p>
              <p className="mt-1 text-xs text-slate-400">{status.lastSuccess}</p>
            </section>

            {status.pings ? (
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Test results</h2>
                <ul className="mt-3 divide-y divide-slate-800">
                  {status.pings.map((ping) => (
                    <li key={ping.envName} className="flex items-center gap-3 py-2 text-sm">
                      <Dot ok={ping.ok} />
                      <span className="font-medium">{ping.label}</span>
                      <span className="text-xs text-slate-500">{ping.status || "—"}</span>
                      <span className="ml-auto text-xs text-slate-400">{ping.note}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Chapter Notes · Review queue</h2>
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500">Only owner-approved drafts become visible to students.</p>
                <button type="button" disabled={notesBusy} onClick={async () => {
                  setNotesBusy(true); setNotesMessage("");
                  try {
                    const response = await fetch("/api/owner/notes/review-queue", { credentials: "same-origin" });
                    const data = await response.json();
                    if (!data.ok) throw new Error(data.error || "Could not refresh queue.");
                    setDrafts(data.drafts as NotesDraft[]);
                  } catch (error) { setNotesMessage(error instanceof Error ? error.message : "Refresh failed."); }
                  finally { setNotesBusy(false); }
                }} className="rounded-lg border border-slate-700 px-3 py-2 text-xs hover:bg-slate-800 disabled:opacity-50">{notesBusy ? "Loading…" : "Refresh queue"}</button>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input value={noteExam} onChange={(event) => setNoteExam(event.target.value)} placeholder="Exam / Board (e.g. JEE Main)" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                <input value={noteClass} onChange={(event) => setNoteClass(event.target.value)} placeholder="Class (e.g. 12)" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                <select value={noteStream} onChange={(event) => setNoteStream(event.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
                  <option>Science</option><option>Arts</option><option>Commerce</option><option>General</option>
                </select>
                <input value={noteSubject} onChange={(event) => setNoteSubject(event.target.value)} placeholder="Subject" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                <input value={noteChapter} onChange={(event) => setNoteChapter(event.target.value)} placeholder="Chapter name" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm sm:col-span-2" />
              </div>
              <button type="button" disabled={notesBusy || !noteSubject.trim() || !noteChapter.trim()} onClick={async () => {
                setNotesBusy(true); setNotesMessage("Generating notes and validating content…");
                try {
                  const response = await fetch("/api/owner/notes/generate", {
                    method: "POST", credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ chapter: { exam: noteExam, board: null, classLevel: noteClass || null, stream: noteStream, subject: noteSubject, chapter: noteChapter, language: "english" } }),
                  });
                  const data = await response.json();
                  if (!data.ok) throw new Error(data.error || "Generation failed.");
                  setNotesMessage("Generated and saved " + noteChapter + " (v" + data.note.content_version + ") for review.");
                  setNoteChapter("");
                  const queueResponse = await fetch("/api/owner/notes/review-queue", { credentials: "same-origin" });
                  const queueData = await queueResponse.json();
                  if (queueData.ok) setDrafts(queueData.drafts as NotesDraft[]);
                } catch (error) { setNotesMessage(error instanceof Error ? error.message : "Generation failed."); }
                finally { setNotesBusy(false); }
              }} className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50">{notesBusy ? "Please wait…" : "Generate chapter notes"}</button>
              {notesMessage ? <p className="mt-3 text-sm text-amber-300">{notesMessage}</p> : null}
              {drafts.length === 0 ? <p className="mt-3 text-sm text-slate-400">No notes waiting for review.</p> : (
                <ul className="mt-3 space-y-3">
                  {drafts.map((draft) => (
                    <li key={draft.id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold">{draft.content?.title || draft.chapter}</p>
                          <p className="mt-1 text-xs text-slate-400">{draft.exam} · {draft.subject} · {draft.chapter} · v{draft.content_version}</p>
                        </div>
                        <button type="button" disabled={notesBusy} onClick={async () => {
                          setNotesBusy(true); setNotesMessage("");
                          try {
                            const response = await fetch("/api/owner/notes/publish", {
                              method: "POST", credentials: "same-origin",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ noteId: draft.id }),
                            });
                            const data = await response.json();
                            if (!data.ok) throw new Error(data.error || "Publish failed.");
                            setDrafts((current) => current.filter((item) => item.id !== draft.id));
                            setNotesMessage("Published " + draft.chapter + " (v" + data.note.content_version + ").");
                          } catch (error) { setNotesMessage(error instanceof Error ? error.message : "Publish failed."); }
                          finally { setNotesBusy(false); }
                        }} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50">Approve & publish</button>
                      </div>
                      {draft.content?.overview ? <p className="mt-3 text-sm text-slate-300">{draft.content.overview}</p> : null}
                      <p className="mt-2 text-xs text-slate-500">{draft.content?.sections?.length || 0} sections · {draft.language}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">

              {status.events.length === 0 ? (
                <p className="mt-3 text-sm text-slate-400">No model calls recorded in this process yet.</p>
              ) : (
                <ul className="mt-3 space-y-1 font-mono text-xs">
                  {status.events.map((event, index) => (
                    <li key={`${event.at}-${index}`} className="flex gap-2">
                      <span className="text-slate-500">{new Date(event.at).toLocaleTimeString()}</span>
                      <span className={event.ok ? "text-emerald-400" : "text-rose-400"}>
                        {event.ok ? "OK" : event.status || "ERR"}
                      </span>
                      <span className="text-slate-300">{event.label}</span>
                      <span className="truncate text-slate-500">{event.model}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="text-xs text-slate-500">
              PIN authentication: <code className="text-slate-400">OWNER_PIN</code> deployment secret.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
