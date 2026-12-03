# Rishi API key rotation

Rishi's DPP worker uses a credential namespace that is separate from Mimi. Add credentials as **Lovable Secrets**; never put real API keys in source code, browser storage, or chat.

## Add keys

For each supported provider, create the matching Rishi-prefixed secret:

- `RISHI_GROQ_API_KEYS`
- `RISHI_GEMINI_API_KEYS`
- `RISHI_HUGGINGFACE_API_KEYS`
- `RISHI_OPENROUTER_API_KEYS`

Each secret accepts any number of keys as a comma-separated list. Example using placeholders only:

```text
RISHI_GROQ_API_KEYS=key_one,key_two,key_three,key_four
```

There is no hard-coded 3-key limit. Add or remove entries in the secret whenever needed. The single-key forms (for example `RISHI_GROQ_API_KEY`) are also accepted.

Optional model overrides use the same prefix, for example `RISHI_GROQ_TEXT_MODELS` and `RISHI_GEMINI_VISION_MODELS`.

## Rotation behaviour

- Rishi reads only `RISHI_*` secrets. Existing Mimi credentials and routing are not used as a fallback.
- Keys rotate within each configured provider; the router then tries other configured providers.
- Rate-limited or temporarily unavailable keys are cooled down. Invalid credentials are skipped until the worker process restarts or the secret is corrected and the service is restarted.
- If all configured candidates fail, the DPP task fails rather than publishing an incomplete result.
- Provider quotas and terms still apply. Rotation is failover between legitimately configured credentials, not a way to bypass provider limits.

Supported provider adapters are Groq, Gemini, Hugging Face, and OpenRouter. Adding a completely new provider requires a code change.
