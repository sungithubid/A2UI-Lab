package lab

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"testing"

	"github.com/sungithubid/A2UI-Lab/internal/a2ui"
	"github.com/sungithubid/A2UI-Lab/internal/event"
	"github.com/sungithubid/A2UI-Lab/internal/platform/fault"
)

// Export real persisted scenario/action output for the official JSON Schema gate.
// The ordinary Go test also checks the version boundary and action idempotency.
func TestA2UIConformance(t *testing.T) {
	var all []event.Event
	for _, scenario := range Scenarios() {
		t.Run(scenario.ID, func(t *testing.T) {
			_, s := fixture(t)
			run := ready(t, s, scenario.ID)
			if run.ProtocolVersion != string(a2ui.Version) {
				t.Fatal("new run used old protocol", run)
			}
			var name, component string
			contextData := map[string]any{}
			switch scenario.ID {
			case "server-health":
				name, component = "view_errors", "view-errors"
			case "support-form":
				name, component = "submit_ticket", "ticket-form"
				contextData = map[string]any{"name": "Ada", "email": "ada@example.test", "summary": "Export failed", "priority": "normal"}
			case "plan-decision":
				name, component = "choose_plan", "plan-decision"
				contextData = map[string]any{"choiceId": "incremental"}
			case "deployment-approval":
				name, component = "decide_deployment", "deployment-confirmation"
				contextData = map[string]any{"decision": "approve"}
			}
			if name != "" {
				wire := a2ui.RendererMessage{Version: "1.0", Action: a2ui.ActionEvent{Name: name, SurfaceID: "main", SourceComponentID: component, Timestamp: "2026-11-30T00:00:00Z", Context: contextData}}
				ctx := context.Background()
				first, err := s.ProtocolAction(ctx, run.ID, wire)
				if err != nil {
					t.Fatal(err)
				}
				wire.Action.Timestamp = "2026-11-30T00:01:00Z"
				second, err := s.ProtocolAction(ctx, run.ID, wire)
				if err != nil || first.LastSeq != second.LastSeq {
					t.Fatal("timestamp changed semantic idempotency", err)
				}
				wire.Action.SourceComponentID = "unregistered"
				if _, err := s.ProtocolAction(ctx, run.ID, wire); !errors.Is(err, fault.ErrInvalid) {
					t.Fatal("unregistered component accepted", err)
				}
			}
			events, err := s.Events(context.Background(), run.ID, 0)
			if err != nil {
				t.Fatal(err)
			}
			for _, e := range events {
				if e.Kind == "validation.error" {
					t.Fatal(e.Payload)
				}
				if e.Kind == "a2ui.message" && e.Payload["version"] != "1.0" {
					t.Fatal("non-1.0 event", e)
				}
			}
			all = append(all, events...)
		})
	}
	if output := os.Getenv("A2UI_CONFORMANCE_OUTPUT"); output != "" {
		data, err := json.Marshal(all)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(output, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestLegacyWaitingRunKeepsProtocolWhenResolved(t *testing.T) {
	repo, s := fixture(t)
	ctx := context.Background()
	current := ready(t, s, "plan-decision")
	baseline, err := s.Events(ctx, current.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	run, err := repo.Create(ctx, "Saved v0.9.1 decision", "plan-decision", "v0.9.1")
	if err != nil {
		t.Fatal(err)
	}
	var legacy []event.Message
	for _, e := range baseline {
		if e.Kind == "a2ui.message" {
			e.Payload["version"] = "v0.9.1"
			if surface, ok := e.Payload["createSurface"].(map[string]any); ok {
				surface["catalogId"] = a2ui.LegacyCatalogID
			}
		}
		legacy = append(legacy, event.Message{Kind: e.Kind, Payload: e.Payload})
	}
	if err := repo.Append(ctx, run.ID, legacy, "waiting_input"); err != nil {
		t.Fatal(err)
	}
	before, _ := s.Events(ctx, run.ID, 0)
	wire := a2ui.RendererMessage{Version: "1.0", Action: a2ui.ActionEvent{Name: "choose_plan", SurfaceID: "main", SourceComponentID: "plan-decision", Timestamp: "2026-11-30T00:00:00Z", Context: map[string]any{"choiceId": "incremental"}}}
	if _, err := s.ProtocolAction(context.Background(), run.ID, wire); err != nil {
		t.Fatal(err)
	}
	unchanged, _ := s.Events(ctx, run.ID, 0)
	oldJSON, _ := json.Marshal(before)
	newJSON, _ := json.Marshal(unchanged[:len(before)])
	if string(oldJSON) != string(newJSON) {
		t.Fatal("legacy event prefix changed")
	}
	after, _ := s.Events(context.Background(), run.ID, int64(len(before)))
	for _, e := range after {
		if e.Kind == "validation.error" {
			t.Fatal(e)
		}
		if e.Kind == "a2ui.message" && e.Payload["version"] != "v0.9.1" {
			t.Fatal("legacy surface changed version", e)
		}
	}
}
