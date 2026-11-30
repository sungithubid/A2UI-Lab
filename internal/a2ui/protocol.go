// Package a2ui isolates the supported A2UI 1.0 protocol and Lab catalog.
package a2ui

import (
	"fmt"

	"github.com/sungithubid/A2UI-Lab/internal/presentation"
)

type ProtocolVersion string

const Version ProtocolVersion = "1.0"
const CatalogID = "https://github.com/sungithubid/A2UI-Lab/catalog/v2"
const MediaType = "application/a2ui+json"

type Component struct {
	ID            string         `json:"id"`
	Component     string         `json:"component"`
	Text          any            `json:"text,omitempty"`
	Children      []string       `json:"children,omitempty"`
	Child         string         `json:"child,omitempty"`
	Action        map[string]any `json:"action,omitempty"`
	Value         any            `json:"value,omitempty"`
	Disabled      bool           `json:"disabled,omitempty"`
	Percent       *float64       `json:"percent,omitempty"`
	CatalogID     string         `json:"@catalogId,omitempty"`
	Accessibility *Accessibility `json:"@accessibility,omitempty"`
	Metadata      *Metadata      `json:"@metadata,omitempty"`
}
type Accessibility struct {
	Label       any    `json:"label,omitempty"`
	Description any    `json:"description,omitempty"`
	Live        string `json:"live,omitempty"`
	Hidden      *bool  `json:"hidden,omitempty"`
}
type Metadata struct {
	Extensions map[string]any `json:"extensions,omitempty"`
}
type Surface struct {
	SurfaceID  string         `json:"surfaceId"`
	CatalogID  string         `json:"catalogId,omitempty"`
	Components []Component    `json:"components,omitempty"`
	DataModel  map[string]any `json:"dataModel,omitempty"`
	Metadata   *Metadata      `json:"metadata,omitempty"`
}
type Components struct {
	SurfaceID  string      `json:"surfaceId"`
	Components []Component `json:"components"`
}
type DataModel struct {
	SurfaceID string `json:"surfaceId"`
	Path      string `json:"path"`
	Value     any    `json:"value"`
}
type Delete struct {
	SurfaceID string `json:"surfaceId"`
}
type Message struct {
	Version          ProtocolVersion `json:"version"`
	CreateSurface    *Surface        `json:"createSurface,omitempty"`
	UpdateComponents *Components     `json:"updateComponents,omitempty"`
	UpdateDataModel  *DataModel      `json:"updateDataModel,omitempty"`
	DeleteSurface    *Delete         `json:"deleteSurface,omitempty"`
}

func Validate(m Message) error {
	if m.Version != Version {
		return fmt.Errorf("unsupported protocol version %q", m.Version)
	}
	count := 0
	id := ""
	if m.CreateSurface != nil {
		count++
		id = m.CreateSurface.SurfaceID
		if m.CreateSurface.CatalogID != "" && m.CreateSurface.CatalogID != CatalogID {
			return fmt.Errorf("unsupported catalog")
		}
		if err := validateComponents(m.CreateSurface.Components, m.CreateSurface.CatalogID); err != nil {
			return err
		}
		if err := validateMetadata(m.CreateSurface.Metadata); err != nil {
			return err
		}
	}
	if m.UpdateComponents != nil {
		count++
		id = m.UpdateComponents.SurfaceID
		if m.UpdateComponents.Components == nil {
			return fmt.Errorf("missing components")
		}
		if err := validateComponents(m.UpdateComponents.Components, CatalogID); err != nil {
			return err
		}
	}
	if m.UpdateDataModel != nil {
		count++
		id = m.UpdateDataModel.SurfaceID
		if !validPointer(m.UpdateDataModel.Path) {
			return fmt.Errorf("invalid data model pointer")
		}
	}
	if m.DeleteSurface != nil {
		count++
		id = m.DeleteSurface.SurfaceID
	}
	if count != 1 || !safeID(id) {
		return fmt.Errorf("expected one message and a nonempty surfaceId")
	}
	return nil
}

// Presenter owns the adjacency-list view, separate from semantic presentation.
type Presenter struct {
	children []string
	seen     map[string]bool
}

func (p *Presenter) Start() Message {
	p.seen = map[string]bool{}
	p.children = nil
	return Message{Version: Version, CreateSurface: &Surface{SurfaceID: "main", CatalogID: CatalogID}}
}
func (p *Presenter) Render(m presentation.Model) []Message {
	// Narrative deltas use the Markdown channel. Text inside cards still uses A2UI.
	if m.Kind == "text-delta" || m.Kind == "thinking-start" || m.Kind == "thinking-delta" || m.Kind == "thinking-end" {
		return nil
	}
	if !p.seen[m.ID] {
		p.seen[m.ID] = true
		p.children = append(p.children, m.ID)
	}
	c := Component{ID: m.ID, Text: m.Text}
	extra := []Component{}
	switch m.Kind {
	case "text":
		c.Component = "Text"
	case "tool-call":
		c.Component = "LabToolCall"
		c.Value = m.Data
	case "tool-result":
		c.Component = "LabToolResult"
		c.Value = m.Data
	case "progress":
		c.Component = "LabProgress"
		c.Percent = &m.Percent
	case "error":
		c.Component = "LabAlert"
	case "image-card", "image-row":
		c.Component = "LabImageCard"
		c.Text = nil
		c.Value = m.Data
		if m.Kind == "image-row" {
			c.Value = cloneWith(m.Data, "layout", "row")
		}
	case "form":
		c = ticketForm(nil, false)
	case "choice":
		c = choice(m.Data, false)
	case "approval":
		c = approval(m.Data, false)
	case "health":
		c.Component = "Card"
		c.Text = nil
		c.Child = "health-content"
		extra = []Component{
			{ID: "health-content", Component: "Column", Children: []string{"health-title", "health-summary", "view-errors"}},
			{ID: "health-title", Component: "Text", Text: "Server health"},
			{ID: "health-summary", Component: "Text", Text: map[string]string{"@path": "/summary"}},
			{ID: "view-errors", Component: "Button", Child: "view-errors-label", Action: map[string]any{"event": map[string]any{"name": "view_errors", "context": map[string]any{}}}},
			{ID: "view-errors-label", Component: "Text", Text: "View errors"},
		}
	}
	components := []Component{{ID: "root", Component: "Column", Children: append([]string{}, p.children...)}, c}
	components = append(components, extra...)
	out := []Message{{Version: Version, UpdateComponents: &Components{SurfaceID: "main", Components: components}}}
	if m.Kind == "health" {
		out = append(out, Message{Version: Version, UpdateDataModel: &DataModel{SurfaceID: "main", Path: "/", Value: map[string]any{"summary": m.Data["summary"]}}})
	}
	return out
}

// ActionResult renders a semantic result on its own surface. It is called once by
// the idempotent Action Router; protocol-specific shapes stay in this adapter.
func ActionResult(view presentation.Model) []Message {
	// The action receipt is distinct from the original interactive surface.
	if view.Kind != "action-result" {
		return nil
	}
	surfaceID := view.ID
	out := []Message{
		{Version: Version, CreateSurface: &Surface{SurfaceID: surfaceID, CatalogID: CatalogID}},
		{Version: Version, UpdateComponents: &Components{SurfaceID: surfaceID, Components: []Component{{ID: "root", Component: "Text", Text: view.Text}}}},
	}
	switch view.Data["action"] {
	case "submit_ticket":
		out = append(out, Message{Version: Version, UpdateComponents: &Components{SurfaceID: "main", Components: []Component{ticketForm(view.Data["result"], true)}}})
	case "choose_plan":
		result := view.Data["result"].(map[string]any)
		data := cloneWith(result["question"].(map[string]any), "selectedChoiceId", result["choiceId"])
		data["customText"] = result["text"]
		out = append(out, Message{Version: Version, UpdateComponents: &Components{SurfaceID: "main", Components: []Component{choice(data, true)}}})
	case "decide_deployment":
		out = append(out, Message{Version: Version, UpdateComponents: &Components{SurfaceID: "main", Components: []Component{approval(map[string]any{"title": "Decision recorded", "description": view.Text, "decision": view.Data["result"].(map[string]any)["decision"]}, true)}}})
	}
	return out
}
