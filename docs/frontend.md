# Frontend

React 19, Vite, TanStack Query/Router, Tailwind and local shadcn-style controls remain.
`features/lab` orchestrates experiments and SSE. `features/renderer` is an independent
component registry with error boundaries. `features/inspector` exposes protocol data;
the timeline shows the complete normalized stream. `lib/events` orders/deduplicates
observations; `lib/a2ui` validates and reduces a contiguous event prefix. Replay uses
that same pure reducer with reset/step/play controls and disables server actions.

REST DTOs are generated in `src/generated/api.ts`; do not hand-edit them. Protocol
state is local renderer state, validated from unknown JSON at its boundary. API and
protocol types are not business logic. Existing local UI and i18n primitives remain
available, but the first Lab screen uses English. No second UI framework is introduced.

Learning lab is a collapsed teaching panel with a typed recipe for each scenario and
buttons selecting actual visible event checkpoints. It offers exact Action retries
and manual SSE delivery disconnection. A new EventSource resumes from the contiguous
cached prefix, never the maximum observed seq; automatic reconnect retains native
Last-Event-ID behavior. Stop run uses the generated lifecycle endpoint. Replay and
historical turns disable these controls. Drafts/connection state/exercise receipts
are local UI state; conversation text, surfaces and outcomes remain event-derived.
See [the learning guide](learning.md).

Thinking uses lib/reasoning.ts, a pure reducer invoked on the contiguous prefix by
chatView and Trace. It anchors phases by start seq, validates sources/lifecycle and
keeps reasoning separate from answer Markdown. Thinking panels auto-collapse on
completion, preserve manual choices, and use safe Markdown with recorded timing.
Visibility controls are local; per-request generation switches submit deepThinking.
Interrupted/failed/incomplete summaries remain visible by default. See thinking.md.

## A2UI 1.0

`lib/a2ui.ts` applies versioned envelopes; `lib/a2ui-data.ts` owns safe nested JSON
Pointer updates and dynamic binding resolution. `lib/a2ui-legacy.ts` is the isolated
v0.9.1 read adapter. The catalog/v2 JSON definition supplies the registered names
and allowed component properties. Inline creation is atomic when initial components
are invalid. Metadata is retained in the reducer, without runtime extension handlers.

The registry renders safe Markdown Text and maps `@accessibility` to native ARIA
attributes. User gestures create the generated `RendererMessage` contract;
`experiment.tsx` sends it to the typed `/a2ui` endpoint using `application/a2ui+json`.
Only the manual saved-action retry exercise uses the normalized `/actions` endpoint.
Replay remains a pure prefix reduction, including diagnostics for unregistered RPCs.
