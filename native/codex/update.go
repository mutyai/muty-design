package main

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"golang.org/x/net/http/httpproxy"
)

//go:embed VERSION
var versionFile string

var connectorVersion = strings.TrimSpace(versionFile)
var releaseVersion = regexp.MustCompile(`^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$`)

const releaseDirectory = appOrigin + "/design/"
const maxInstallerBytes = 100 << 20

type installerMetadata struct {
	Bytes  int64  `json:"bytes"`
	SHA256 string `json:"sha256"`
}

type connectorRelease struct {
	Version    string                       `json:"version"`
	Installers map[string]installerMetadata `json:"installers"`
}

func installerName(platform, arch string) string {
	if arch == "amd64" {
		arch = "x64"
	} else if arch != "arm64" {
		return ""
	}
	switch platform {
	case "darwin":
		return "muty-connector-macOS-" + arch + ".pkg"
	case "windows":
		return "muty-connector-Windows-" + arch + ".exe"
	default:
		return ""
	}
}

func newerRelease(candidate, current string) bool {
	if !releaseVersion.MatchString(candidate) || !releaseVersion.MatchString(current) {
		return false
	}
	a, b := strings.Split(candidate, "."), strings.Split(current, ".")
	for i := range a {
		if a[i] != b[i] {
			return len(a[i]) > len(b[i]) || (len(a[i]) == len(b[i]) && a[i] > b[i])
		}
	}
	return false
}

func rejectReleaseRedirect(_ *http.Request, _ []*http.Request) error {
	return http.ErrUseLastResponse
}

func newUpdateClient(ctx context.Context, env []string, discover func() proxyRoutes) (*http.Client, func(), error) {
	scopedEnv, stop, err := terminalNetwork(ctx, env, discover)
	if err != nil {
		return nil, stop, err
	}
	// Read only the scoped environment. The GUI process never changes its proxy variables.
	values := make(map[string]string)
	for _, entry := range scopedEnv {
		key, value, ok := strings.Cut(entry, "=")
		if ok {
			values[key] = value
		}
	}
	value := func(key string) string {
		if v := values[key]; v != "" {
			return v
		}
		return values[strings.ToLower(key)]
	}
	proxy := &httpproxy.Config{HTTPProxy: value("HTTP_PROXY"), HTTPSProxy: value("HTTPS_PROXY"), NoProxy: value("NO_PROXY")}
	if proxy.HTTPSProxy == "" {
		proxy.HTTPSProxy = value("ALL_PROXY")
	}
	findProxy := proxy.ProxyFunc()
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = func(req *http.Request) (*url.URL, error) { return findProxy(req.URL) }
	return &http.Client{
		Transport: transport, Timeout: 90 * time.Second,
		CheckRedirect: rejectReleaseRedirect,
	}, func() {
		transport.CloseIdleConnections()
		stop()
	}, nil
}

type installerProgress struct {
	received, total int64
	percent         int
	show            func(int)
}

func (p *installerProgress) Write(data []byte) (int, error) {
	p.received += int64(len(data))
	percent := min(99, int(p.received*100/p.total))
	if p.show != nil && percent != p.percent {
		p.percent = percent
		p.show(percent)
	}
	return len(data), nil
}

func releaseFile(ctx context.Context, client *http.Client, endpoint string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	response, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if response.StatusCode != http.StatusOK {
		response.Body.Close()
		return nil, fmt.Errorf("update service returned %s", response.Status)
	}
	return response, nil
}

func checkRelease(ctx context.Context, client *http.Client, directory, installer string) (connectorRelease, error) {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	response, err := releaseFile(ctx, client, directory+"muty-connector-update.json")
	if err != nil {
		return connectorRelease{}, err
	}
	defer response.Body.Close()
	const limit = 16 << 10
	body, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return connectorRelease{}, err
	}
	var release connectorRelease
	if len(body) > limit || json.Unmarshal(body, &release) != nil || !releaseVersion.MatchString(release.Version) {
		return connectorRelease{}, errors.New("invalid update manifest")
	}
	metadata := release.Installers[installer]
	digest, err := hex.DecodeString(metadata.SHA256)
	if err != nil || len(digest) != sha256.Size || metadata.Bytes < 1 || metadata.Bytes > maxInstallerBytes {
		return connectorRelease{}, errors.New("installer unavailable")
	}
	return release, nil
}

func downloadInstaller(ctx context.Context, client *http.Client, directory, filename, folder string, release connectorRelease, progress func(int)) (string, error) {
	metadata := release.Installers[filename]
	response, err := releaseFile(ctx, client, directory+filename+"?v="+release.Version)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	if response.ContentLength >= 0 && response.ContentLength != metadata.Bytes {
		return "", errors.New("installer size mismatch")
	}

	file, err := os.CreateTemp(folder, ".download-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(file.Name())
	hash := sha256.New()
	meter := &installerProgress{total: metadata.Bytes, show: progress}
	size, copyErr := io.Copy(io.MultiWriter(file, hash, meter), io.LimitReader(response.Body, metadata.Bytes+1))
	closeErr := file.Close()
	if err := errors.Join(copyErr, closeErr); err != nil {
		return "", err
	}
	if size != metadata.Bytes || !strings.EqualFold(hex.EncodeToString(hash.Sum(nil)), metadata.SHA256) {
		return "", errors.New("installer verification failed")
	}

	destination := filepath.Join(folder, filename)
	if err := os.Rename(file.Name(), destination); err != nil {
		return "", err
	}
	return destination, nil
}
