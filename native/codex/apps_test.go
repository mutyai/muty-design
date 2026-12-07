package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

func TestIndependentSaaSConnections(t *testing.T) {
	const other = "https://notes.example"
	const oldOrigin = appOrigin
	config := `[{"name":"Notes Studio","domains":["notes.example"]}]`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(config)) }))
	defer server.Close()
	token := strings.Repeat("b", 64)
	p := &pairings{apps: &appCatalog{endpoint: server.URL, client: server.Client()}, file: filepath.Join(t.TempDir(), "connections.json"), tokens: map[string]string{token: oldOrigin}, pending: map[string]approval{}}
	c := connector{pairs: p, registry: &terminalRegistry{checked: time.Now()}}
	call := func(method, path, origin, auth, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Host = address
		r.Header.Set("Origin", origin)
		r.Header.Set("Authorization", "Bearer "+auth)
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		w := httptest.NewRecorder()
		c.ServeHTTP(w, r)
		return w
	}
	state := strings.Repeat("a", 64)
	page := call("GET", "/authorize?state="+state+"&origin="+url.QueryEscape(other)+"&name=Wrong", "", "", "")
	if page.Code != 200 || !strings.Contains(page.Body.String(), "Notes Studio") || !strings.Contains(page.Body.String(), other) || strings.Contains(page.Body.String(), "Wrong") {
		t.Fatal("consent did not identify registered application")
	}
	csrf := regexp.MustCompile(`name="approval" value="([a-f0-9]+)"`).FindStringSubmatch(page.Body.String())
	if len(csrf) != 2 {
		t.Fatal("missing consent")
	}
	approved := call("POST", "/authorize", "http://"+address, "", "approval="+csrf[1])
	if approved.Code != 200 || !strings.Contains(approved.Body.String(), other) {
		t.Fatal("approval failed")
	}
	data, err := os.ReadFile(p.file)
	if err != nil {
		t.Fatal(err)
	}
	var saved map[string]string
	if err = json.Unmarshal(data, &saved); err != nil {
		t.Fatal(err)
	}
	var second string
	for k, origin := range saved {
		if origin == other {
			second = k
		}
	}
	if second == "" || saved[token] != oldOrigin {
		t.Fatal("legacy pairing lost")
	}
	if call("POST", "/connect", other, second, "").Code != 200 || call("POST", "/connect", oldOrigin, token, "").Code != 200 {
		t.Fatal("connection failed")
	}
	if call("POST", "/disconnect", oldOrigin, second, "").Code != 403 || call("POST", "/connect", other, token, "").Code != 403 {
		t.Fatal("cross-site credentials accepted")
	}
	if call("POST", "/disconnect", other, second, "").Code != 200 || call("POST", "/connect", other, second, "").Code != 403 || call("POST", "/connect", oldOrigin, token, "").Code != 200 {
		t.Fatal("independent revocation failed")
	}
	if call("OPTIONS", "/generate", "https://sub.notes.example", "", "").Code != 403 {
		t.Fatal("unregistered origin accepted")
	}
}
