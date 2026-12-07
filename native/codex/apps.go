package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Existing installations can continue using Design even when the catalog is offline.
func legacyDesign(origin string) bool {
	return origin == appOrigin || legacyAppOrigin != "" && origin == legacyAppOrigin
}

type appCatalog struct {
	mu       sync.Mutex
	endpoint string
	client   *http.Client
	names    map[string]string
	expires  time.Time
}

var publishedApps = &appCatalog{
	endpoint: releaseDirectory + "muty-connector-apps.json",
	client:   &http.Client{CheckRedirect: rejectReleaseRedirect},
}
var dnsLabel = regexp.MustCompile("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")

func validDomain(domain string) bool {
	if len(domain) > 253 || !strings.Contains(domain, ".") {
		return false
	}
	for _, label := range strings.Split(domain, ".") {
		if !dnsLabel.MatchString(label) {
			return false
		}
	}
	return true
}

func (catalog *appCatalog) fetch(ctx context.Context) (map[string]string, error) {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	response, err := releaseFile(ctx, catalog.client, catalog.endpoint)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	const limit = 64 << 10
	body, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return nil, err
	}
	var apps []struct {
		Name    string
		Domains []string
	}
	if len(body) > limit || json.Unmarshal(body, &apps) != nil {
		return nil, errors.New("invalid application catalog")
	}
	names := map[string]string{}
	for _, app := range apps {
		if strings.TrimSpace(app.Name) == "" || len(app.Domains) == 0 {
			return nil, errors.New("invalid application")
		}
		for _, domain := range app.Domains {
			origin := "https://" + domain
			if !validDomain(domain) || names[origin] != "" {
				return nil, errors.New("invalid or duplicate application domain")
			}
			names[origin] = app.Name
		}
	}
	return names, nil
}

func (p *pairings) appName(ctx context.Context, origin string) string {
	if legacyDesign(origin) {
		return "Muty Design"
	}
	domain, ok := strings.CutPrefix(origin, "https://")
	if !ok || !validDomain(domain) {
		return ""
	}
	p.mu.Lock()
	name := p.settings.Sites[origin]
	p.mu.Unlock()
	if name != "" {
		return name
	}
	catalog := p.apps
	if catalog == nil {
		catalog = publishedApps
	}
	catalog.mu.Lock()
	defer catalog.mu.Unlock()
	if time.Now().After(catalog.expires) {
		names, err := catalog.fetch(ctx)
		if err != nil {
			catalog.names = nil
			catalog.expires = time.Now().Add(10 * time.Second)
		} else {
			catalog.names = names
			catalog.expires = time.Now().Add(5 * time.Minute)
		}
	}
	return catalog.names[origin]
}
