package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// Opt-in integration check; uses the accounts already signed in on this computer.
func TestInstalledTerminals(t *testing.T) {
	if os.Getenv("MUTY_TERMINAL_LIVE") != "1" {
		t.Skip("set MUTY_TERMINAL_LIVE=1 to check installed accounts")
	}
	registry := &terminalRegistry{}
	for _, backend := range registry.discover().Terminals {
		t.Run(backend.ID, func(t *testing.T) {
			token := strings.Repeat("a", 64)
			c := connector{pairs: &pairings{tokens: map[string]string{token: appOrigin}}, registry: registry, env: os.Environ(), running: make(chan struct{}, 1)}
			body, _ := json.Marshal(map[string]any{"terminal": backend.ID, "prompt": `Reply only with this JSON object: {"connected":true}. Do not use tools.`, "images": []string{}})
			r := httptest.NewRequest("POST", "/generate", strings.NewReader(string(body)))
			r.Host = address
			r.Header.Set("Origin", appOrigin)
			r.Header.Set("Authorization", "Bearer "+token)
			w := httptest.NewRecorder()
			start := time.Now()
			c.ServeHTTP(w, r)
			t.Logf("%s: HTTP %d, %s", backend.Name, w.Code, time.Since(start).Round(time.Millisecond))
			if w.Code != 200 {
				t.Fatalf("terminal request failed: %s", w.Body.String())
			}
			var result struct{ Text string }
			if json.Unmarshal(w.Body.Bytes(), &result) != nil || !strings.Contains(result.Text, `"connected"`) {
				t.Fatal("terminal returned no requested JSON")
			}
		})
	}
}
