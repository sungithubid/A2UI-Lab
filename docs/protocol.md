# Protocol and API contracts

Protocol baseline checked 2026-11-30: **A2UI 1.0**, released 2026-11-11.
Sources: [release announcement](https://developers.googleblog.com/a2ui-10-build-delightful-fast-reliable-agentic-experiences/),
[official evolution guide](https://github.com/a2ui-project/a2ui/blob/main/docs/public/specification/v1.0-evolution-guide.md),
and [agent-to-renderer schema](https://a2ui.org/specification/v1_0/agent_to_renderer.json).
The wire version literal is `"1.0"`, without a `v` prefix. Raw A2UI JSON uses
`application/a2ui+json`; the Lab event stream remains `text/event-stream` containing
persisted event DTOs. REST event lists and Run responses remain `application/json`.

The Lab catalog ID is `https://github.com/sungithubid/A2UI-Lab/catalog/v2`
(an identifier, not a hosted endpoint). `docs/a2ui-catalog.json` declares
`protocolVersion`, `catalogId`, a component map, an empty function map, and
`anyComponent` / `anyFunction` schemas. It references only its own definitions and
1.0 common types. Schema resolution in tests is local; the renderer never fetches
catalogs or `$ref` targets from the network.

## Supported 1.0 profile

- Exactly one operation per versioned envelope: `createSurface`, `updateComponents`,
  `updateDataModel`, or `deleteSurface`. Component updates use a flat adjacency list;
  `root` is the implicit immutable Surface container's child. Defining a component
  named `Surface` is rejected. Incremental component references remain supported.
- `createSurface` accepts optional inline `components`, `dataModel` and
  `metadata.extensions`. `catalogId` is an optional surface default. Components
  resolve their explicit `@catalogId` first, then that default; an absent or unknown
  catalog produces a diagnostic. Only the Lab catalog is registered. Duplicate
  surface creation fails. Each run has its own renderer session; React keys and
  accessibility IDs additionally include run ID.
- `updateDataModel.value` is required. A supplied path replaces that value; `null`
  deletes the key (array items are removed). Missing path, `""`, or `/` targets the
  root; root values must be objects or `null` (clears the model). Nested object and
  existing array paths support JSON Pointer `~0` / `~1` escaping. Prototype keys,
  empty non-root segments, invalid escapes, out-of-range array indices and paths
  through scalars fail explicitly. Updates preserve earlier replay prefixes.
- Text bindings use `{"@path":"/user/name"}`. Text supports safe Markdown;
  headings use Markdown markers, and only `body` / `caption` variants are accepted.
  Event context and optional `userMessage` bindings resolve against the surface data
  when the user acts. Escaped literal keys use `@@`.
- Component envelope mixins use `@catalogId`, `@accessibility` and `@metadata`.
  Accessibility supports bound labels/descriptions, live announcements and hidden
  state. Extension metadata is preserved as data, without executing handlers.
  New payloads emit only the final 1.0 `@` names; early draft aliases are not emitted.
- The catalog includes Text, Column/Row (static children), Card, Button, LabToolCall,
  LabToolResult, LabProgress, LabAlert, LabImageCard, LabForm, LabChoice and LabApproval.
  Lab-prefixed components are custom components, not official Basic Catalog additions.

This is a bounded application catalog, **not the full Basic Catalog or an arbitrary
A2UI execution engine**. Functions, templates, `@checks`, arbitrary catalog loading,
catalog mixing with unregistered catalogs, and A2A `sendDataModel` transport are not
advertised. `theme` is removed. `callRendererFunction` and `agentFunctionResponse`
produce explicit diagnostics: no functions or pending RPCs are registered. No
function, Agent, tool or LLM runs during replay. Unknown components show a diagnostic
fallback; malformed known components fail validation. Missing references render
placeholders and cycles/depth overflow render errors, without crashing or executing
HTML/code. Server validation failures persist as `validation.error`.

## Upgrade and stored history

New runs record protocolVersion `1.0` and use catalog/v2. No database migration or
history rewrite is required. A separate read adapter accepts persisted `v0.9.1`
messages/catalog/v1, converts legacy Text `path` bindings in memory, and preserves
the original stored payload. A surface cannot change protocol versions mid-stream.
Resolving a legacy waiting interaction emits v0.9.1/catalog/v1 UI messages, while
new runs emit only 1.0. The existing normalized Action endpoint remains available
for saved retry exercises and old callers. See [ADR 0014](decisions/0014-a2ui-1-0.md).

Official schema snapshots and license live in `internal/a2ui/spec`. `make test` and
`make verify` check actual persisted output from all nine Mock scenarios plus four
Action continuations against those schemas and the Lab catalog, without network
access or credentials. Runtime protocol validation stays independent of Agent code.

## REST

- POST `/api/runs`: `{prompt, scenarioId, conversationId?, parentRunId?}` → Run (201).
  Omit both IDs for a new conversation; continuation requires the latest finished
  parent in the named conversation (409 for stale/running/waiting input or 100 turns).
  The server builds history; clients cannot supply authoritative messages/UI history.
- GET `/api/runs/{id}/conversation`: all surviving runs in this conversation, ordered
  by turnIndex. Run includes conversationId and turnIndex.
- GET `/api/runs?offset=0`: up to 100 runs, newest first.
- GET `/api/runs/{id}`: run metadata/status and lastSeq.
- DELETE `/api/runs/{id}`: delete a non-running run and cascade its events (204).
- DELETE `/api/runs`: `{confirm: true}` → `{deleted: number}` (200). Explicit
  confirmation is required. Cancels and drains active workers, then atomically
  deletes every run and its events, including waiting interactions and paginated
  history. Creates/actions are serialized with deletion; no late worker writes
  can recreate history. Empty history returns zero; new runs remain available.
- GET `/api/runs/{id}/events?after=0`: up to 1000 ordered events for replay.
- GET `/api/scenarios`: built-in scenario metadata.
- POST `/api/runs/{id}/a2ui`: A2UI 1.0 renderer Action → updated Run.
- POST `/api/runs/{id}/actions`: legacy/application-normalized envelope → updated Run.

OpenAPI is generated at `docs/openapi.json`, served at `/api/openapi.json`.
Each user message starts a run; a separate `/input` endpoint is unnecessary for this slice. Scenario editing and real Agent adapters remain deferred.
No workspace IDs or user-supplied roles are involved in this local-only model.

## Stream

GET `/api/runs/{id}/stream` is raw SSE, outside Huma's buffered timeout handler.
Each `event: lab` carries the same Event DTO as REST: id, runId, seq, kind, timestamp,
payload. `id:` is the sequence number; `Last-Event-ID` takes precedence over `after`.
Connections flush immediately, poll committed events at 100ms and reconnect after
10-second windows. Browsers retry at 500ms. No in-memory event bus or websocket.
Run execution is independent of the observing browser. Maximum eight concurrent
mock runs, each with a 20-second runtime budget. Shutdown cancels/drains workers;
startup appends run.interrupted to any previously running record.

## Actions

The renderer sends `application/a2ui+json` to `/api/runs/{id}/a2ui`:

```json
{"version":"1.0","action":{"name":"view_errors","surfaceId":"main","sourceComponentId":"view-errors","timestamp":"2026-11-30T00:00:00Z","context":{}}}
```

`userMessage` and `metadata.extensions` are optional descriptive data and grant no
capability. The server derives run ID from the URL and normalizes the wire Action
into the domain router. Version, timestamp, component, surface, action and domain
input are validated. A successful first submission stores `a2ui.action` and the
normalized `action.received` in the same transaction as its results. Semantic
idempotency ignores wire timestamps, userMessage and metadata; an equivalent retry
adds nothing, while changed domain input conflicts. The saved normalized form is
still accepted by `/api/runs/{id}/actions`:

```json
{"version":1,"runId":"...","surfaceId":"main","componentId":"view-errors","category":"tool","action":"view_errors","data":{}}
```

Capabilities are scoped to the persisted scenario and its lifecycle:

| Scenario | Component | Action | Data | Ready state |
| --- | --- | --- | --- | --- |
| server-health | view-errors | view_errors | empty object | completed |
| support-form | ticket-form | submit_ticket | name, email, summary, priority | waiting_input |
| plan-decision | plan-decision | choose_plan | choiceId, plus text for custom | waiting_input |
| deployment-approval | deployment-confirmation | decide_deployment | decision: approve or reject | waiting_input |

All are category `tool`. Path/body run IDs and main surface must match. Server-side
validation rejects missing/extra fields, invalid email, unsupported priority and
oversized values. Identical retries return the original run; changed retries conflict.
The action, domain result, presentation, protocol updates and final status commit in
one transaction. Rejected input does not mutate the log.

`waiting_input` is persisted, not a live goroutine or an expiring network request.
Startup recovery only interrupts `running` runs. Form submission creates a local
`ticket.created` event; approval records `approval.resolved` and only then
`agent.resumed` / mock tool lifecycle. Rejection records `run.cancelled` with no tool
execution. This is deterministic fixture continuation, not Eino interrupt/resume.

New additive Lab catalog components:
- LabImageCard: bundled image, alt text, title, description and HTTPS URL; optional
  row layout for left-image/right-text lists. Native navigation opens a new tab and
  never submits a server action. Only `/scenario-images/[a-z0-9-]+.svg` images load.
- LabForm: bounded fields of type text/email/textarea/select and an event action.
  Draft edits are local; submitted values and disabled state are protocol snapshots.
- LabChoice: 2–6 candidate options with stable IDs, title/description/recommended,
  allowCustom and customMaxLength. Clicking a candidate confirms it immediately.
  Option 3 contains an always-visible inline textarea and confirmation button. Resolved snapshots keep all options plus
  selectedChoiceId/customText and disabled=true.
- LabApproval: explicit approve/reject choices, operation summary and saved decision.

All four are custom Lab components, not additions to the official Basic Catalog.
External URL schemes/credentials, malformed form definitions and unsafe field names
are rejected by the renderer validator. Local illustrations require no external image
service or CSP relaxation. Replay never submits a form or decision; it restores the
saved values and disabled state from the event prefix.

## Hybrid rendering and trace events

New `run.started` events carry `rendering: "hybrid"`, conversationId and turnIndex.
`model.text_delta` contains messageId/text and renders through safe Markdown. A2UI
messages describe only cards, progress, forms, decisions and other structured UI.
Both channels share the run sequence and cursor. The first component update anchors
a Surface inside the Agent bubble; later updates preserve that position. IDs are
scoped by run. A new text block begins after an intervening Surface. Old runs without
the marker render their original A2UI snapshot path without duplicate narrative.

`trace.context` records source run IDs, omitted turns, byte/turn budgets and measured
construction time. `model.request` stores `{adapter:"mock", externalCall:false,
request:{prompt,scenarioId,messages,uiContext},textBuffer}` exactly before invocation.
Messages contain role/content and optional sourceRunId; uiContext contains semantic
facts and run/scenario/status references, never the component tree. These are Lab
adapter parameters, not a vendor's LLM API schema. `model.response` records status,
outputCharacters and durationMs. Tools/actions retain their existing event payloads.
The trace viewer derives spans from these ordered events, including interruption.

Continuation makes previous-turn actions read-only (409). Resolve pending inputs
first. Deleting a run removes its events and, if empty, its conversation; request
snapshots already stored in later runs are historical records and remain intact.

### Chat Completions messages preview

Trace projects the saved `model.request.request` into `{ "messages": [...] }`.
Each message contains only `role` and string `content`. Historical UI semantic facts
are appended as labeled data to the assistant message with the matching source run;
they are never promoted into system instructions or fabricated tool-call messages.
The current prompt is already the final user message and is not duplicated.
Missing or malformed saved context yields an explicit diagnostic and the original
snapshot remains inspectable. Existing stored runs use the same projection.

This is a read-only compatibility preview, not a complete provider HTTP request:
no model or sampling parameters are configured. Runtime fields, including scenario,
source IDs, textBuffer, adapter and externalCall, remain in the collapsed original
snapshot. Persisted events and the actual Mock request contract are unchanged.
See [ADR 0010](decisions/0010-chat-request-preview.md).

## Plan decision lifecycle

The Mock emits `decision.required` with semantic candidate options, then exits in
`waiting_input`. Presentation maps this to a LabChoice component. The server reads
persisted candidates before accepting `choose_plan`, never trusting client-supplied
labels or options. Candidate submission is `{ "choiceId": "incremental" }` or
`{ "choiceId": "rebuild" }`; custom submission is
`{ "choiceId": "custom", "text": "My plan" }`. Custom text is trimmed, required,
and limited to 500 Unicode characters in this scenario. Unexpected fields and
unknown IDs are rejected without appending events.

One transaction records action.received, decision.resolved, agent.resumed,
action.completed, the locked original card, result surface, and run.completed.
Identical retries append nothing; a different choice conflicts. Pending decisions
survive process restarts. Replay never submits a decision. The chosen title and
custom text are semantic context for the next turn; drafts remain browser-local.
This Mock records a choice without running a real implementation or tool.
