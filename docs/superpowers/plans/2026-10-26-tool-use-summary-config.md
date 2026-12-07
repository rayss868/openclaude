# Tool-Use Summary Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `/config` setting to control tool-use summary model requests, disabled by default.

**Architecture:** Persist `toolUseSummariesEnabled` in user settings and have `buildQueryConfig()` derive the per-query gate from that value. The existing query loop already checks `config.gates.emitToolUseSummaries`; leave that path intact and default the new setting to false. Expose the preference in `/config` using its existing boolean setting pattern.

**Tech Stack:** TypeScript, Zod settings schema, React/Ink `/config`, Bun tests.

## Global Constraints

- Touch only tool-use summary generation; do not alter hooks, title generation, away summaries, semantic session search, or model selection.
- When `toolUseSummariesEnabled` is missing and the legacy environment variable is unset/false, summaries must be disabled; an explicit persisted boolean takes precedence over that environment variable.
- Do not add dependencies.
- Do not create a commit unless explicitly requested.

---

## File Structure

- `src/utils/settings/types.ts`: add the optional boolean settings field and describe its default-off behavior.
- `src/query/config.ts`: derive `gates.emitToolUseSummaries` from `getSettingsForSource('userSettings')?.toolUseSummariesEnabled` when defined; if undefined, preserve the legacy opt-in environment variable fallback.
- `src/query/config.test.ts`: cover unset/false/true query gate behavior.
- `src/components/Settings/Config.tsx`: add a boolean `/config` item that persists the setting and updates the current menu state.
- `docs/settings-reference.md`: document the `/config` preference and default.

### Task 1: Define and test the default-off query gate

**Files:**
- Modify: `src/utils/settings/types.ts`
- Modify: `src/query/config.ts`
- Create: `src/query/config.test.ts`

- [ ] Add focused tests showing an unset setting with no environment variable disables summaries, an unset setting with the legacy environment variable enabled enables them, explicit `false` overrides an enabled environment variable, and explicit `true` enables summaries.
- [ ] Run `bun test src/query/config.test.ts` and confirm the new behavior fails before implementation.
- [ ] Add `toolUseSummariesEnabled: z.boolean().optional()` and make `buildQueryConfig()` prefer `getSettingsForSource('userSettings')?.toolUseSummariesEnabled` when it is a boolean; only when it is `undefined`, fall back to `isEnvTruthy(process.env.CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES)`.
- [ ] Run `bun test src/query/config.test.ts` and confirm all cases pass.

### Task 2: Add the `/config` toggle and document it

**Files:**
- Modify: `src/components/Settings/Config.tsx`
- Modify: `docs/settings-reference.md`

- [ ] Add a boolean setting item labeled `Tool-use summaries`, defaulting to `settingsData?.toolUseSummariesEnabled ?? false`; on change, persist via `updateSettingsForSource('userSettings', ...)` and update the local config-menu state following adjacent boolean settings.
- [ ] Add a settings-reference entry explaining that enabling it sends one auxiliary model request after completed tool batches, and that it is off by default.
- [ ] Run `bun run typecheck` and `bun test src/query/config.test.ts`.

### Task 3: Verify no request occurs when disabled

**Files:**
- Modify: `src/query` test coverage if an existing query-loop fixture can assert summary generation is skipped; otherwise keep this covered through the tested query gate and existing gate condition in `src/query.ts`.

- [ ] Inspect `src/query.ts` summary-generation condition and verify it remains guarded by `config.gates.emitToolUseSummaries` before invoking `generateToolUseSummary`.
- [ ] Run the focused query tests selected from the existing query suite, plus `bun run check` if focused validation passes.
- [ ] Confirm enabled mode still reaches the existing summary generation path; do not change its request model or trigger frequency.
