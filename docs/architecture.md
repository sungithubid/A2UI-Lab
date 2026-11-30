# A2UI Lab architecture

A local, single-process engineering laboratory. The first slice has no accounts or
workspaces. The HTTP listener is restricted to a loopback IP; browser requests are
checked against configured origins and hosts. A reverse proxy must provide access
control before remote deployment. Historical SaaS migrations remain immutable;
existing tables and data are retained but no longer exposed by the application.

```text
Persisted conversation → bounded semantic context → Mock Agent request
                                                    ↓
                                    semantic events → Presentation
                                                    ↓
                                  Markdown deltas / A2UI adapter
                                                    ↓
SQLite event log → resumable SSE → hybrid chat reducer → chat bubbles + surfaces
         ↑                                                   ↓
         └──────────── validated Action Router ──────────────┘
```

`internal/agent` owns the runtime interface, with no protocol types. `presentation`
turns semantic events into a small display model. `a2ui` owns versioned envelopes,
the Lab catalog, validation and adaptation. `modules/lab` owns run lifecycle,
transactional persistence, HTTP translation and persisted-event streaming.

Each run has increasing sequence numbers. Semantic, presentation, protocol,
validation, action and lifecycle records share one event log. A database transaction
appends each batch and updates run status. Readers only observe committed batches.
A mock run is bounded and independent of SSE connections. Shutdown cancels workers;
startup marks unfinished runs interrupted with an appended event. SSE uses sequence
IDs, Last-Event-ID / after cursors and bounded connection windows for reconnects.
Replay reduces stored text deltas and A2UI events from the same prefix; it never invokes an Agent or Presenter. Legacy runs without the hybrid marker render their stored A2UI text once.

The stable baseline is [A2UI 1.0](https://a2ui.org/specification/v1_0/agent_to_renderer.json)
(checked 2026-11-30), with a versioned Lab catalog rather than the full Basic Catalog.
The adapter emits `1.0` and `@path` bindings. The renderer supports inline surface
state, nested data updates/null deletion, accessibility, extension metadata and
standard renderer Actions. The typed `/api/runs/{id}/a2ui` HTTP adapter normalizes
Actions into the existing allowlisted domain router; accepted wire Actions and
results are persisted atomically. Functions/templates are not registered or executed.
Official JSON Schemas validate real scenario output in the offline quality gate.

Historical v0.9.1 events are immutable. An isolated frontend read adapter converts
old bindings in memory; pending legacy actions keep emitting their run's original
version/catalog. A surface cannot switch versions. No applied migrations change,
and no data migration is required. See [ADR 0014](decisions/0014-a2ui-1-0.md).

Invariants: Eino is an adapter, never the architecture. LLM output is semantic by
default. Tools return domain data. A2UI is presentation, not the domain. The renderer
has no business logic. Every rendered state is explained by an ordered event prefix.
Protocol code is versioned and independent of Agent execution. Actions are validated
against server-owned capabilities; rendered buttons cannot select arbitrary tools.

Storage uses the existing SQLite/goose/sqlc infrastructure. Migration 00003 adds
runs and events. Built-in scenarios are versioned code rather than a redundant
mutable table. Historical identity and notes tables are intentionally not dropped.

Human input is represented by a persisted waiting_input lifecycle state. Workers
finish after publishing input.required or approval.required. An allowlisted action
validates input against the scenario and resolves it in one atomic event batch.
Pending interactions survive restart; only running executions are recovered as
interrupted. No new tables or long-lived Agent goroutines are needed. See ADR 0008.

## Conversations and context

Migration 00004 groups runs into conversations with ordered turn indexes; existing
runs get independent conversations without rewriting their events. A new POST /runs
without conversationId starts a conversation. Continuation requires conversationId
and the current parentRunId. Service serialization rejects concurrent/stale parents,
running or waiting_input predecessors and more than 100 turns. Earlier-turn actions
are read-only. Each surface is scoped by run ID plus surface ID, avoiding collisions
between multiple `main` surfaces across turns.

Context is assembled on the server from persisted narrative and allowlisted semantic
facts. At most eight recent whole turns fit a 32,000-byte serialized request budget;
older turns are omitted, never silently summarized by another model. Request metadata
records selected run IDs and omissions. UI trees, trace snapshots and contact form
values are excluded. Ordinary prompts remain verbatim. Raw local history can contain
form input; this is not a general PII-redaction or secret-detection system.

Text is coalesced before persistence: first chunk immediately, then up to 50 ms or
128 characters, with flushes before non-text events, message-ID changes and terminal
states. Buffers are run-local. The single event log supplies both render paths and
records the observed chunks, so replay never reruns the timing policy. Narrative is
never duplicated into A2UI Text components. Card-local text still uses A2UI.

Trace is a projection of persisted context/request/response, tool, action and protocol
events. The exact application Request passed to Mock is persisted before invocation;
output metadata measures elapsed time and output characters, not tokens or cost.
No external LLM HTTP request exists in this slice. See ADR 0009.

The request inspector defaults to a Chat Completions role/content messages preview.
It is derived from the immutable Mock snapshot, with UI facts retained in their
assistant turn and runtime metadata shown separately. No provider is configured;
see ADR 0010 for the display-only boundary and malformed-input diagnostics.

Plan decisions follow the same persisted waiting_input/action lifecycle as forms.
The semantic decision.required payload owns candidate definitions; action validation
reads them from the run log. LabChoice renders immediate candidate confirmation and
custom input, while the server atomically persists the resolved choice and locked
snapshot. No new database schema or long-lived Agent worker is introduced. See ADR 0011.

## Interaction teaching baseline

Nine Mock scenarios include a partial-stream failure fixture. Stop is a typed lifecycle
operation, separate from component Actions: it records runtime.stop_requested, cancels
and drains the active worker, and returns the persisted terminal state. Received text
is flushed during finalization. Already interrupted stops are idempotent; inactive
completed/failed/waiting_input records reject stop. A completion race returns the
actual saved state. Caller disconnection does not undo accepted cancellation.

Learning lab recipes select saved event checkpoints. Manual SSE reconnect uses the
last contiguous cached seq; automatic reconnect uses Last-Event-ID. Disconnection
does not cancel Agent execution. The Action retry exercise sends the exact saved
envelope and relies on the existing atomic single-interaction contract. Replay and
historical inspection disable exercise controls. See ADR 0012 and the learning guide.

## Optional thinking output

Create.deepThinking is an optional per-turn boolean, copied into agent.Request and
saved in model.request/run.started without a schema change. Mock emits labelled
model.reasoning_started/delta/completed phases before its narrative when enabled.
Thinking shares the event log and buffering policy but never becomes model.text_delta
or an A2UI component. The buffer flushes on channel/ID changes and termination.

The pure reasoning reducer validates phases, derives time/status from recorded events,
and supplies both chat and Trace. Reasoning summaries are excluded from later messages
and UI facts. Per-turn hide/show and manual expansion are local preferences; generation
flags and content are persisted. provider_summary is reserved for actual displayable
adapter output, not private model state. See ADR 0013 and thinking.md.
