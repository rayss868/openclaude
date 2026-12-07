# Toggle for Tool-Use Summaries

## Goal

Let users control the optional LLM request that generates a short label for completed tool batches. The setting is available in `/config` and is disabled by default to avoid unsolicited model calls.

## Scope

- Add an optional `toolUseSummariesEnabled` boolean to user settings.
- Add a `/config` boolean toggle labeled “Tool-use summaries”.
- Make the query config gate read the persisted setting, treating missing as `false`.
- Keep the existing environment variable only if required for compatibility; its interaction with the setting must not override the user's explicit `/config` choice.
- Do not change hooks, session-title generation, away summaries, semantic session search, or the main model selection.

## Behavior and verification

When disabled, OpenClaude does not call the summary-generation model after tool batches. When enabled, current behavior is retained. Tests cover the missing-setting default, both toggle values, persistence, and the query gate.
