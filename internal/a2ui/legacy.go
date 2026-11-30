package a2ui

// LegacyVersion and LegacyCatalogID are only used to continue persisted runs.
// New runs always use Version and CatalogID. Historical events are never rewritten.
const LegacyVersion ProtocolVersion = "v0.9.1"
const LegacyCatalogID = "https://github.com/sungithubid/A2UI-Lab/catalog/v1"

func ActionResultForVersion(viewVersion string, messages []Message) []Message {
	if viewVersion != string(LegacyVersion) {
		return messages
	}
	for i := range messages {
		messages[i].Version = LegacyVersion
		if messages[i].CreateSurface != nil {
			messages[i].CreateSurface.CatalogID = LegacyCatalogID
		}
	}
	return messages
}

// ValidatePersisted accepts legacy output only at the old run continuation boundary.
func ValidatePersisted(m Message) error {
	if m.Version == LegacyVersion {
		m.Version = Version
		if m.CreateSurface != nil {
			surface := *m.CreateSurface
			if surface.CatalogID == LegacyCatalogID {
				surface.CatalogID = CatalogID
			}
			m.CreateSurface = &surface
		}
	}
	return Validate(m)
}
