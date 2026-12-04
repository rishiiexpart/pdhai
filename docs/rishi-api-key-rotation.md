# Rishi API key rotation

Rishi's DPP worker uses a credential namespace that is separate from Mimi. Add credentials as **Lovable Secrets**; never put real API keys in source code, browser storage, or chat.

## Add keys

For each supported provider, create the matching Rishi-prefixed secret:

- `RISHI_GROQ_API_KEYS`
- `RISHI_GEMINI_API_KEYS`
- `RISHI_HUGGINGFACE_API_KEYS`
- `RISHI_OPENROUTER_API_KEYS`
- `RISHI_OPENAI_API_KEYS` (optional; paid provider, disabled by default)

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


## OpenAI: hard-disabled unless explicitly authorized

OpenAI API usage is paid usage. Rishi will **not** send an OpenAI request merely because an OpenAI key exists.

All of the following are required before OpenAI can enter provider rotation:
1. `RISHI_OPENAI_API_KEYS` (or `RISHI_OPENAI_API_KEY`) contains a valid API key.
2. `RISHI_OPENAI_ENABLED=true`.
3. `RISHI_ALLOW_PAID_API=true` — a separate explicit paid-usage authorization.
4. At least one owner-selected model in `RISHI_OPENAI_TEXT_MODELS` and/or `RISHI_OPENAI_VISION_MODELS`.

Both switches default to absent/false. No OpenAI model is selected automatically. With the current ₹0-only configuration, leave both switches unset or false and do not add an OpenAI key. The adapter remains dormant and DPP continues using configured free providers. A ChatGPT subscription is not automatically used as API credit; ChatGPT and API billing are separate.

Only change both switches after the owner explicitly approves paid API use and sets a spending limit in the API account. Never put keys in source code or the browser.
