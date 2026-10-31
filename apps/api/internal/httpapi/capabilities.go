package httpapi

import (
	"encoding/json"
	"net/http"
)

// CapabilitySchemaVersion is the wire schema version for /api/v1/capabilities.
const CapabilitySchemaVersion = 1

// CapabilityState is the truthful readiness of a product capability.
type CapabilityState string

// Planned is the only state Vulund can report today: no CAD, quoting,
// nesting or export processor is implemented in this bootstrap.
const Planned CapabilityState = "planned"

// Capability is one stable product area and its current readiness.
type Capability struct {
	ID    string          `json:"id"`
	Label string          `json:"label"`
	State CapabilityState `json:"state"`
}

// Capabilities is the response document for GET /api/v1/capabilities.
type Capabilities struct {
	SchemaVersion int          `json:"schemaVersion"`
	Service       string       `json:"service"`
	Capabilities  []Capability `json:"capabilities"`
}

// PlannedCapabilities returns a fresh copy of the stable capability catalogue.
func PlannedCapabilities() []Capability {
	return []Capability{
		{ID: "step-analysis", Label: "STEP analysis", State: Planned},
		{ID: "dxf-analysis", Label: "DXF analysis", State: Planned},
		{ID: "quoting", Label: "Deterministic quoting", State: Planned},
		{ID: "nesting", Label: "2D nesting", State: Planned},
		{ID: "exports", Label: "Exports", State: Planned},
	}
}

func capabilitiesHandler(w http.ResponseWriter, r *http.Request) {
	// Set shared headers first so every response path, including 405, matches
	// the published contract in packages/contracts/README.md.
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
			"error":   "method_not_allowed",
			"message": "Only GET and HEAD are supported for the capabilities contract.",
		})
		return
	}
	writeJSON(w, http.StatusOK, Capabilities{
		SchemaVersion: CapabilitySchemaVersion,
		Service:       "vulund-api",
		Capabilities:  PlannedCapabilities(),
	})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
