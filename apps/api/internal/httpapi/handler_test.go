package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHealth(t *testing.T) {
	recorder := httptest.NewRecorder()
	NewHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	var value map[string]string
	if err := json.Unmarshal(recorder.Body.Bytes(), &value); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != 200 || value["status"] != "ok" || value["service"] != "vulund-api" {
		t.Fatalf("unexpected health: %d %v", recorder.Code, value)
	}
}

func TestCapabilitiesContract(t *testing.T) {
	recorder := httptest.NewRecorder()
	NewHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/v1/capabilities", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.Code)
	}
	if got := recorder.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("content-type = %q", got)
	}
	if got := recorder.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("cache-control = %q", got)
	}
	var doc struct {
		SchemaVersion int    `json:"schemaVersion"`
		Service       string `json:"service"`
		Capabilities  []struct {
			ID    string `json:"id"`
			Label string `json:"label"`
			State string `json:"state"`
		} `json:"capabilities"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &doc); err != nil {
		t.Fatalf("decode: %v (body %s)", err, recorder.Body.String())
	}
	if doc.SchemaVersion != 1 || doc.Service != "vulund-api" {
		t.Fatalf("envelope = %d %q", doc.SchemaVersion, doc.Service)
	}
	wantIDs := []string{"step-analysis", "dxf-analysis", "quoting", "nesting", "exports"}
	if len(doc.Capabilities) != len(wantIDs) {
		t.Fatalf("capabilities length = %d, want %d", len(doc.Capabilities), len(wantIDs))
	}
	seen := map[string]bool{}
	for i, capability := range doc.Capabilities {
		if capability.ID != wantIDs[i] {
			t.Fatalf("capability %d id = %q, want %q", i, capability.ID, wantIDs[i])
		}
		if capability.State != "planned" {
			t.Fatalf("capability %q state = %q, want planned", capability.ID, capability.State)
		}
		if strings.TrimSpace(capability.Label) == "" {
			t.Fatalf("capability %q has empty label", capability.ID)
		}
		if seen[capability.ID] {
			t.Fatalf("duplicate capability id %q", capability.ID)
		}
		seen[capability.ID] = true
	}
}

func TestCapabilitiesHeadHasNoBody(t *testing.T) {
	server := httptest.NewServer(NewHandler())
	t.Cleanup(server.Close)
	response, err := server.Client().Head(server.URL + "/api/v1/capabilities")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", response.StatusCode)
	}
	if got := response.Header.Get("Content-Type"); got != "application/json" {
		t.Fatalf("content-type = %q", got)
	}
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	if len(body) != 0 {
		t.Fatalf("HEAD body = %q, want empty", body)
	}
}

func TestCapabilitiesUnsupportedMethods(t *testing.T) {
	for _, method := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		t.Run(method, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			NewHandler().ServeHTTP(recorder, httptest.NewRequest(method, "/api/v1/capabilities", strings.NewReader(`{}`)))
			if recorder.Code != http.StatusMethodNotAllowed {
				t.Fatalf("status = %d, want 405", recorder.Code)
			}
			if got := recorder.Header().Get("Allow"); got != "GET, HEAD" {
				t.Fatalf("allow = %q, want %q", got, "GET, HEAD")
			}
			if got := recorder.Header().Get("Cache-Control"); got != "no-store" {
				t.Fatalf("cache-control = %q, want %q", got, "no-store")
			}
			var body map[string]string
			if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
				t.Fatalf("decode: %v", err)
			}
			if body["error"] != "method_not_allowed" {
				t.Fatalf("error = %q", body["error"])
			}
		})
	}
}

func TestUnknownRouteReturnsJSONNotFound(t *testing.T) {
	recorder := httptest.NewRecorder()
	NewHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/v1/missing", nil))
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", recorder.Code)
	}
	var body map[string]string
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body["error"] != "not_found" {
		t.Fatalf("error = %q", body["error"])
	}
}
