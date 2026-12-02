import { keyLabel, lastSuccessLine, lastSwitchLine, recentAttempts, type AttemptEvent } from "../ai/failover-log";
import { PROVIDERS, providerKeySlots, readEnvValue, type EnvLike, type ProviderId } from "../ai/providers";

/**
 * Read-only snapshot for the `/owner` panel.
 *
 * Pure: it never calls a provider and never returns a key. Callers get a masked
 * fingerprint, the variable name, and the rotation order the router will actually use.
 */

export type OwnerKeyRow = {
  label: string;
  envName: string;
  configured: boolean;
  fingerprint: string;
};

export type OwnerRotationSlot = {
  label: string;
  envName: string;
  fingerprint: string;
};

export type OwnerEvent = {
  at: number;
  label: string;
  model: string;
  status: number;
  ok: boolean;
};

export type OwnerStatus = {
  keys: OwnerKeyRow[];
  rotation: OwnerRotationSlot[];
  lastSwitch: string;
  lastSuccess: string;
  events: OwnerEvent[];
  /** Only present when the panel asked to ping every key. */
  pings?: { label: string; envName: string; ok: boolean; status: number; ms: number; note: string }[];
  pinSource: "OWNER_PIN" | "default";
  checkedAt: number;
};

/** The four keys the panel is asked to report on, in display order. */
const CANONICAL: readonly { label: string; envName: string }[] = [
  { label: "OpenRouter", envName: "OPENROUTER_API_KEY" },
  { label: "Gemini #1", envName: "API_KEY1_GEMINI" },
  { label: "Gemini #2", envName: "API_KEY2_GEMINI" },
  { label: "Gemini #3", envName: "API_KEY3_GEMINI" },
];

/** Rotation order used by `/api/ask`: OpenRouter first, then Gemini key 1, 2, 3. */
const ROTATION_PROVIDERS: readonly ProviderId[] = ["openrouter", "gemini"];

/** Last 4 characters only, so a screenshot of this panel never leaks a working key. */
export function maskKey(key: string): string {
  if (key.length <= 4) return "•".repeat(key.length);
  return `${"•".repeat(Math.min(6, key.length - 4))}${key.slice(-4)}`;
}

function firstKey(value: string | undefined): string {
  if (!value) return "";
  return value.split(/[,\s]+/).map((part) => part.trim()).find(Boolean) ?? "";
}

export function buildOwnerStatus(env: EnvLike, now: number = Date.now()): OwnerStatus {
  const keys: OwnerKeyRow[] = CANONICAL.map((row) => {
    const own = firstKey(readEnvValue(env, row.envName));
    return {
      label: row.label,
      envName: row.envName,
      configured: Boolean(own),
      fingerprint: own ? maskKey(own) : "",
    };
  });

  const rotation: OwnerRotationSlot[] = [];
  for (const provider of ROTATION_PROVIDERS) {
    const spec = PROVIDERS.find((entry) => entry.id === provider);
    if (!spec) continue;
    for (const slot of providerKeySlots(env, spec)) {
      rotation.push({
        label: keyLabel(provider, slot.index),
        envName: slot.envName,
        fingerprint: maskKey(slot.key),
      });
    }
  }

  const events: OwnerEvent[] = recentAttempts().map((event: AttemptEvent) => ({
    at: event.at,
    label: keyLabel(event.provider, event.keyIndex),
    model: event.model,
    status: event.status,
    ok: event.ok,
  }));

  return {
    keys,
    rotation,
    lastSwitch: lastSwitchLine(),
    lastSuccess: lastSuccessLine(),
    events,
    pinSource: (env["OWNER_PIN"] ?? "").trim() ? "OWNER_PIN" : "default",
    checkedAt: now,
  };
}
