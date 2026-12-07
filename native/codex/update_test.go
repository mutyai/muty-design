package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"testing"
)

func TestNewerConnectorRelease(t *testing.T) {
	for _, test := range []struct {
		candidate, installed string
		newer                bool
	}{
		{"1.0.2", "1.0.1", true},
		{"1.10.0", "1.9.20", true},
		{"2.0.0", "1.99.99", true},
		{"1.0.2", "1.0.2", false},
		{"1.0.1", "1.0.2", false},
		{"1.0.02", "1.0.1", false},
		{"1.0.2/../bad", "1.0.1", false},
	} {
		if newerRelease(test.candidate, test.installed) != test.newer {
			t.Errorf("newerRelease(%q, %q) should be %t", test.candidate, test.installed, test.newer)
		}
	}
}

func TestConnectorUpdateVerifiesInstaller(t *testing.T) {
	filename := installerName("windows", "amd64")
	if filename != "muty-connector-Windows-x64.exe" {
		t.Fatalf("wrong installer name: %s", filename)
	}
	payload := []byte("test installer")
	digest := sha256.Sum256(payload)
	release := connectorRelease{Version: "2.1.0", Installers: map[string]installerMetadata{
		filename: {Bytes: int64(len(payload)), SHA256: hex.EncodeToString(digest[:])},
	}}
	mux := http.NewServeMux()
	mux.HandleFunc("/muty-connector-update.json", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(release)
	})
	mux.HandleFunc("/"+filename, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("v") != release.Version {
			t.Error("installer request must identify the release")
		}
		_, _ = w.Write(payload)
	})
	server := httptest.NewServer(mux)
	defer server.Close()

	ctx := context.Background()
	directory := server.URL + "/"
	checked, err := checkRelease(ctx, server.Client(), directory, filename)
	if err != nil || checked.Version != release.Version {
		t.Fatalf("could not read release: %v", err)
	}
	if _, err := checkRelease(ctx, server.Client(), directory, installerName("darwin", "arm64")); err == nil {
		t.Fatal("accepted a release without an installer for this platform")
	}
	folder := t.TempDir()
	lastPercent := 0
	dst, err := downloadInstaller(ctx, server.Client(), directory, filename, folder, checked, func(percent int) {
		if percent <= lastPercent || percent > 99 {
			t.Errorf("unexpected download progress %d after %d", percent, lastPercent)
		}
		lastPercent = percent
	})
	if err != nil {
		t.Fatal(err)
	}
	if lastPercent != 99 {
		t.Fatal("missing progress before verification")
	}
	file, err := os.ReadFile(dst)
	if err != nil || string(file) != string(payload) {
		t.Fatalf("wrong installer content: %v", err)
	}

	badFolder := t.TempDir()
	checked.Installers[filename] = installerMetadata{Bytes: int64(len(payload)), SHA256: hex.EncodeToString(make([]byte, sha256.Size))}
	if _, err := downloadInstaller(ctx, server.Client(), directory, filename, badFolder, checked, nil); err == nil {
		t.Fatal("accepted a package with an invalid checksum")
	}
	if entries, err := os.ReadDir(badFolder); err != nil || len(entries) != 0 {
		t.Fatal("failed download left an installer behind")
	}
}

func TestUpdaterUsesSystemProxyWithExplicitBypass(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.String() != "http://updates.example/release" {
			t.Errorf("unexpected URL %s", r.URL)
		}
		w.WriteHeader(200)
	}))
	defer upstream.Close()

	client, stop, err := newUpdateClient(context.Background(), []string{"NO_PROXY=internal.example"}, func() proxyRoutes {
		return func(u *url.URL) ([]string, error) { return []string{upstream.URL}, nil }
	})
	if err != nil {
		t.Fatal(err)
	}
	defer stop()

	response, err := releaseFile(context.Background(), client, "http://updates.example/release")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	request, err := http.NewRequest(http.MethodGet, "https://internal.example/release", nil)
	if err != nil {
		t.Fatal(err)
	}
	proxy, err := client.Transport.(*http.Transport).Proxy(request)
	if err != nil || proxy != nil {
		t.Fatalf("explicit bypass did not take effect: %v %v", proxy, err)
	}
}
