package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
