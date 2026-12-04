import type { ProviderId } from "./providers";

/**
 * Small in-memory record of provider/key attempts, read by the PIN-protected `/owner`
 * panel.
 *
 * Deliberately bounded and non-persistent: it exists to answer "which key answered, and
 * what made us switch?" during a session. Keys are never stored here — only the provider,
 * the key slot index and the HTTP status.
 */

export type AttemptEvent = {
  at: number;
  task: string;
  provider: ProviderId;
  /** 0-based slot: `0` is the first key of that provider. */
  keyIndex: number;
  model: string;
  /** HTTP status, or `0` for a connection/timeout failure. */
  status: number;
  ok: boolean;
};

const MAX_EVENTS = 60;
const events: AttemptEvent[] = [];

export function recordAttempt(event: Omit<AttemptEvent, "at"> & { at?: number }): void {
  events.push({ ...event, at: event.at ?? Date.now() });
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
}

export function recentAttempts(limit = 20): AttemptEvent[] {
  return events.slice(-limit);
}

/** Test seam. */
export function resetFailoverLog(): void {
  events.length = 0;
}

/** Human label for a key slot, e.g. `OpenRouter`, `Gemini #2`. */
export function keyLabel(provider: ProviderId, keyIndex: number): string {
  if (provider === "gemini") return `Gemini #${keyIndex + 1}`;
  if (provider === "openrouter") return keyIndex === 0 ? "OpenRouter" : `OpenRouter #${keyIndex + 1}`;
  if (provider === "openai") return keyIndex === 0 ? "OpenAI" : `OpenAI #${keyIndex + 1}`;
  return `${provider} #${keyIndex + 1}`;
}

export function clockTime(at: number): string {
  const date = new Date(at);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

/** `OpenRouter 429 at 09:12 -> Auto-switched to Gemini #1` */
export function describeSwitch(failed: AttemptEvent, next?: AttemptEvent): string {
  const from = keyLabel(failed.provider, failed.keyIndex);
  const status = failed.status ? String(failed.status) : "connection error";
  const to = next ? keyLabel(next.provider, next.keyIndex) : "the next free model";
  return `${from} ${status} at ${clockTime(failed.at)} -> Auto-switched to ${to}`;
}

/** The most recent failure, with whatever was tried immediately after it. */
export function lastSwitchLine(history: AttemptEvent[] = recentAttempts()): string {
  for (let i = history.length - 1; i >= 0; i--) {
    const event = history[i]!;
    if (event.ok) continue;
    return describeSwitch(event, history[i + 1]);
  }
  return "No failover yet in this process - no key has failed.";
}

/** `Gemini #1 answered at 09:14 (gemini-3.5-flash-lite)` */
export function lastSuccessLine(history: AttemptEvent[] = recentAttempts()): string {
  for (let i = history.length - 1; i >= 0; i--) {
    const event = history[i]!;
    if (!event.ok) continue;
    return `${keyLabel(event.provider, event.keyIndex)} answered at ${clockTime(event.at)} (${event.model})`;
  }
  return "No successful model call recorded yet in this process.";
}
