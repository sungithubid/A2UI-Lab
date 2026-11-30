package a2ui

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"unicode"
)

func safeID(s string) bool {
	return s != "" && s != "__proto__" && s != "constructor" && s != "prototype"
}

func validPointer(s string) bool {
	if s == "" || s == "/" {
		return true
	}
	if !strings.HasPrefix(s, "/") {
		return false
	}
	for _, part := range strings.Split(s[1:], "/") {
		for i := 0; i < len(part); i++ {
			if part[i] == '~' {
				i++
				if i == len(part) || (part[i] != '0' && part[i] != '1') {
					return false
				}
			}
		}
		if !safeID(strings.ReplaceAll(strings.ReplaceAll(part, "~1", "/"), "~0", "~")) {
			return false
		}
	}
	return true
}

func validText(v any) bool {
	if _, ok := v.(string); ok {
		return true
	}
	// Normalize map[string]string and map[string]any identically.
	b, err := json.Marshal(v)
	if err != nil {
		return false
	}
	var binding map[string]any
	if json.Unmarshal(b, &binding) != nil || len(binding) != 1 {
		return false
	}
	path, ok := binding["@path"].(string)
	return ok && validPointer(path)
}

func validateMetadata(m *Metadata) error {
	if m == nil {
		return nil
	}
	for name := range m.Extensions {
		for i, r := range name {
			if !(r == '_' || unicode.IsLetter(r) || (i > 0 && (unicode.IsDigit(r) || unicode.IsMark(r)))) {
				return fmt.Errorf("invalid extension name %q", name)
			}
		}
		if name == "" {
			return fmt.Errorf("empty extension name")
		}
	}
	return nil
}

func validateComponents(components []Component, defaultCatalog string) error {
	if len(components) > 200 {
		return fmt.Errorf("maximum 200 components")
	}
	seen := map[string]bool{}
	for _, c := range components {
		if !safeID(c.ID) || seen[c.ID] {
			return fmt.Errorf("empty, unsafe or duplicate component ID")
		}
		seen[c.ID] = true
		catalog := c.CatalogID
		if catalog == "" {
			catalog = defaultCatalog
		}
		if catalog != CatalogID {
			return fmt.Errorf("missing or unsupported component catalog")
		}
		if err := validateMetadata(c.Metadata); err != nil {
			return err
		}
		if a := c.Accessibility; a != nil {
			if (a.Label != nil && !validText(a.Label)) || (a.Description != nil && !validText(a.Description)) {
				return fmt.Errorf("invalid accessibility binding")
			}
			if a.Live != "" && a.Live != "off" && a.Live != "polite" && a.Live != "assertive" {
				return fmt.Errorf("invalid accessibility live setting")
			}
		}
		switch c.Component {
		case "Text":
			if !validText(c.Text) {
				return fmt.Errorf("invalid Text value or binding")
			}
		case "Column", "Row":
			if c.Children == nil {
				return fmt.Errorf("container needs children")
			}
			for _, id := range c.Children {
				if !safeID(id) {
					return fmt.Errorf("invalid child reference")
				}
			}
		case "Card", "Button":
			if !safeID(c.Child) {
				return fmt.Errorf("component needs child")
			}
		case "LabImageCard", "LabForm", "LabApproval", "LabChoice":
			if err := validateInteractive(c); err != nil {
				return err
			}
		case "LabToolCall", "LabToolResult":
			if _, ok := c.Value.(map[string]any); !ok {
				return fmt.Errorf("tool needs object value")
			}
		case "LabProgress":
			if c.Percent == nil || math.IsNaN(*c.Percent) || *c.Percent < 0 || *c.Percent > 100 {
				return fmt.Errorf("invalid progress percentage")
			}
		case "LabAlert":
		default:
			return fmt.Errorf("unknown component: %s", c.Component)
		}
		if strings.HasPrefix(c.Component, "Lab") && c.Component != "LabImageCard" && c.Component != "LabForm" && c.Component != "LabApproval" && c.Component != "LabChoice" {
			if _, ok := c.Text.(string); !ok {
				return fmt.Errorf("Lab component needs literal text")
			}
		}
		if c.Component == "Button" || c.Component == "LabForm" || c.Component == "LabApproval" || c.Component == "LabChoice" {
			e, ok := c.Action["event"].(map[string]any)
			if !ok || len(c.Action) != 1 {
				return fmt.Errorf("component needs an event action")
			}
			if name, ok := e["name"].(string); !ok || name == "" {
				return fmt.Errorf("action needs a name")
			}
			for key := range e {
				if key != "name" && key != "context" && key != "userMessage" {
					return fmt.Errorf("unsupported event property")
				}
			}
			if message, exists := e["userMessage"]; exists && !validText(message) {
				return fmt.Errorf("invalid action userMessage")
			}
		}
	}
	return nil
}

// Preserve an explicitly empty children list; omitting it would violate the catalog.
func (c Component) MarshalJSON() ([]byte, error) {
	type plain Component
	data, err := json.Marshal(plain(c))
	if err != nil || c.Children == nil || len(c.Children) != 0 {
		return data, err
	}
	var value map[string]any
	if err := json.Unmarshal(data, &value); err != nil {
		return nil, err
	}
	value["children"] = []string{}
	return json.Marshal(value)
}
