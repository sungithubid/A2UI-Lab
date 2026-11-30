package a2ui

import (
	"fmt"
	"time"

	"github.com/sungithubid/A2UI-Lab/internal/action"
	"github.com/sungithubid/A2UI-Lab/internal/platform/fault"
)

// RendererMessage is the supported renderer-to-agent message from A2UI 1.0.
// Function calls are not advertised by the Lab catalog.
type RendererMessage struct {
	Version string      `json:"version" enum:"1.0"`
	Action  ActionEvent `json:"action"`
}
type ActionEvent struct {
	Name              string         `json:"name" minLength:"1" maxLength:"100"`
	SurfaceID         string         `json:"surfaceId" minLength:"1" maxLength:"100"`
	SourceComponentID string         `json:"sourceComponentId" minLength:"1" maxLength:"100"`
	Timestamp         string         `json:"timestamp" format:"date-time"`
	Context           map[string]any `json:"context"`
	UserMessage       *string        `json:"userMessage,omitempty"`
	Metadata          *Metadata      `json:"metadata,omitempty"`
}

func NormalizeAction(runID string, m RendererMessage) (action.Envelope, error) {
	if m.Version != string(Version) || !safeID(m.Action.SurfaceID) || !safeID(m.Action.SourceComponentID) || m.Action.Name == "" || m.Action.Context == nil {
		return action.Envelope{}, fmt.Errorf("%w: invalid A2UI action", fault.ErrInvalid)
	}
	if _, err := time.Parse(time.RFC3339Nano, m.Action.Timestamp); err != nil {
		return action.Envelope{}, fmt.Errorf("%w: invalid action timestamp", fault.ErrInvalid)
	}
	if err := validateMetadata(m.Action.Metadata); err != nil {
		return action.Envelope{}, fmt.Errorf("%w: %v", fault.ErrInvalid, err)
	}
	return action.Envelope{Version: 1, RunID: runID, SurfaceID: m.Action.SurfaceID, ComponentID: m.Action.SourceComponentID, Category: "tool", Action: m.Action.Name, Data: m.Action.Context}, nil
}
