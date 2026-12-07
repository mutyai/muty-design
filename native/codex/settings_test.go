package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestLocalWebsiteSettings(t *testing.T) {
	const site = "https://notes.example"
	p := &pairings{
		file:        filepath.Join(t.TempDir(), "connections.json"),
		settingsKey: strings.Repeat("a", 64), settingsUntil: time.Now().Add(time.Minute),
		tokens: map[string]string{}, pending: map[string]approval{},
	}
	c := connector{pairs: p}
	settings := func(key, origin string, form url.Values) *httptest.ResponseRecorder {
		method := http.MethodGet
		if form != nil {
			method = http.MethodPost
		}
		req := httptest.NewRequest(method, "/settings?key="+key, strings.NewReader(form.Encode()))
		req.Host = address
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		rec := httptest.NewRecorder()
		c.ServeHTTP(rec, req)
		return rec
	}
	form := url.Values{"name": {"Notes"}, "site": {"Notes.Example"}, "action": {"add"}}
	if settings("", "", nil).Code != http.StatusForbidden ||
		settings(p.settingsKey, site, form).Code != http.StatusForbidden {
		t.Fatal("settings available without local menu access")
	}
	if settings(p.settingsKey, "http://"+address, form).Code != http.StatusSeeOther ||
		!strings.Contains(settings(p.settingsKey, "", nil).Body.String(), site) {
		t.Fatal("could not save or display added site")
	}
	req := httptest.NewRequest(http.MethodGet, "/authorize?state="+strings.Repeat("f", 64)+"&origin="+url.QueryEscape(site), nil)
	req.Host = address
	rec := httptest.NewRecorder()
	c.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "Added on this computer") || len(p.tokens) != 0 {
		t.Fatal("manual registration must still require consent")
	}
	if settings(p.settingsKey, "http://"+address, url.Values{"site": {site}, "action": {"home"}}).Code != http.StatusSeeOther ||
		p.homepage() != site || p.openTitle() != "Open Notes" {
		t.Fatal("menu shortcut did not update")
	}
	reloaded := &pairings{file: p.file}
	if err := reloaded.loadSettings(); err != nil || reloaded.homepage() != site {
		t.Fatalf("shortcut did not persist: %v", err)
	}
	oldToken, notesToken := strings.Repeat("b", 64), strings.Repeat("c", 64)
	p.tokens[oldToken] = appOrigin
	p.tokens[notesToken] = site
	if settings(p.settingsKey, "http://"+address, url.Values{"site": {site}, "action": {"remove"}}).Code != http.StatusSeeOther ||
		p.homepage() != appOrigin+"/design" || p.isLocalSite(site) || len(p.pending) != 0 ||
		p.authenticated("Bearer "+notesToken, site) || !p.authenticated("Bearer "+oldToken, appOrigin) {
		t.Fatal("removal must revoke this site's access and restore the default shortcut")
	}
}

func TestSiteOriginRejectsAmbiguousInput(t *testing.T) {
	for _, value := range []string{"http://notes.example", "*.example.com", "https://notes.example/path", "https://notes.example?x=1", "https://notes.example:8080", "https://localhost", "https://127.0.0.1", "https://notes.example@other.example"} {
		if siteOrigin(value) != "" {
			t.Errorf("accepted %q", value)
		}
	}
}

func TestLocalSettingsOmitsLoginStartup(t *testing.T) {
	key := strings.Repeat("a", 64)
	p := &pairings{settingsKey: key, settingsUntil: time.Now().Add(time.Minute)}
	url := "/settings?key=" + key
	page := httptest.NewRecorder()
	p.serveSettings(page, httptest.NewRequest(http.MethodGet, url, nil))
	if page.Code != http.StatusOK || strings.Contains(page.Body.String(), "startup-") ||
		strings.Contains(page.Body.String(), `role="switch"`) {
		t.Fatal("the local settings page must omit login startup controls")
	}
	for _, action := range []string{"startup-on", "startup-off", "startup-settings"} {
		post := httptest.NewRequest(http.MethodPost, url, strings.NewReader("action="+action))
		post.Header.Set("Origin", "http://"+address)
		post.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		reply := httptest.NewRecorder()
		p.serveSettings(reply, post)
		if !strings.Contains(reply.Body.String(), desktopText("connector.unknown_settings_action")) {
			t.Errorf("the local settings page must reject %q", action)
		}
	}
}
