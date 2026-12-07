package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestTerminalProxySelection(t *testing.T) {
	for _, in := range [][]string{{"ALL_PROXY=socks5://example.test:1080"}, {"HTTP_PROXY=a", "https_proxy=b"}} {
		env, done, err := terminalNetwork(context.Background(), in, func() proxyRoutes { t.Fatal("explicit settings should win"); return nil })
		if err != nil {
			t.Fatal(err)
		}
		done()
		if !reflect.DeepEqual(in, env) {
			t.Fatal("modified existing environment")
		}
	}
	in := []string{"TERM=test"}
	env, done, err := terminalNetwork(context.Background(), in, func() proxyRoutes { return nil })
	if err != nil {
		t.Fatal(err)
	}
	done()
	if !reflect.DeepEqual(env, in) {
		t.Fatal("added proxy with no system configuration")
	}
}

func TestSystemFillsOnlyMissingProxyScheme(t *testing.T) {
	original := []string{"http_proxy=http://user.example:9000", "NO_PROXY=.internal.example"}
	calls := 0
	env, done, err := terminalNetwork(context.Background(), original, func() proxyRoutes {
		calls++
		return func(*url.URL) ([]string, error) { return []string{""}, nil }
	})
	if err != nil {
		t.Fatal(err)
	}
	defer done()
	if calls != 1 || !slices.Equal(env[:len(original)], original) {
		t.Fatal("existing configuration changed")
	}
	for _, entry := range env[len(original):] {
		if !strings.HasPrefix(strings.ToLower(entry), "https_proxy=") {
			t.Fatal("overrode existing setting")
		}
	}
	if !hasProxyEnv(env, "https_proxy") || hasProxyEnv(original, "https_proxy") {
		t.Fatal("missing or leaked child proxy")
	}
}

func TestScopedProxyRouting(t *testing.T) {
	tlsSite := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "tls response") }))
	defer tlsSite.Close()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Proxy-Authorization") != "" {
			t.Error("local credential forwarded")
		}
		if r.URL.Path != "/via" {
			t.Errorf("unexpected upstream path %s", r.URL.Path)
		}
		fmt.Fprint(w, "upstream")
	}))
	defer upstream.Close()
	var used []string
	routes := func(u *url.URL) ([]string, error) {
		used = append(used, u.String())
		if u.Path == "/via" {
			return []string{upstream.URL}, nil
		}
		return nil, fmt.Errorf("no such route")
	}
	env, closeProxy, err := terminalNetwork(context.Background(), []string{"MY_KEY=value", "NO_PROXY=private.test"}, func() proxyRoutes { return routes })
	if err != nil {
		t.Fatal(err)
	}
	defer closeProxy()
	var address string
	for _, v := range env {
		if s, ok := strings.CutPrefix(v, "https_proxy="); ok {
			address = s
		}
	}
	endpoint, err := url.Parse(address)
	if err != nil || endpoint.User == nil {
		t.Fatal("missing private proxy")
	}
	transport := tlsSite.Client().Transport.(*http.Transport).Clone()
	transport.Proxy = http.ProxyURL(endpoint)
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport}
	check := func(link string, code int, want string) {
		t.Helper()
		r, err := client.Get(link)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		s, _ := io.ReadAll(r.Body)
		if r.StatusCode != code || !strings.Contains(string(s), want) {
			t.Fatalf("response %d", r.StatusCode)
		}
	}
	check("http://site.example/via", 200, "upstream")
	check("http://site.example/other", 502, "unavailable")
	check(tlsSite.URL, 200, "tls response")
	if !reflect.DeepEqual(used, []string{"http://site.example/via", "http://site.example/other"}) {
		t.Fatal("wrong per-URL routing")
	}
	bare := *endpoint
	bare.User = nil
	unauthenticated := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(&bare)}}
	response, err := unauthenticated.Get("http://site.example/via")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	unauthenticated.CloseIdleConnections()
	if response.StatusCode != 407 {
		t.Fatal("proxy accepted unauthenticated request")
	}
	closeProxy()
	if c, err := net.Dial("tcp", endpoint.Host); err == nil {
		c.Close()
		t.Fatal("proxy survived job")
	}
}

func TestProxyConnectThroughUpstream(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "CONNECT" || r.Host != "some.example:443" {
			t.Error("wrong tunnel destination")
		}
		c, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			return
		}
		defer c.Close()
		fmt.Fprint(rw, "HTTP/1.1 200 OK\r\n\r\n")
		rw.Flush()
		s, _ := rw.ReadString('\n')
		fmt.Fprint(c, s)
	}))
	defer upstream.Close()
	tunnel, err := dialProxyTunnel(context.Background(), upstream.URL, "some.example:443")
	if err != nil {
		t.Fatal(err)
	}
	defer tunnel.Close()
	fmt.Fprint(tunnel, "hello\n")
	got, err := bufio.NewReader(tunnel).ReadString('\n')
	if err != nil || got != "hello\n" {
		t.Fatal("unsuccessful upstream tunnel")
	}
}

func TestWindowsManualProxy(t *testing.T) {
	config := "http=proxy.test:8080;https=tls-proxy.test:443;socks=socks.test:1080"
	for _, tt := range []struct{ address, want string }{
		{"http://www.example.net/s", "http://proxy.test:8080"}, {"https://www.example.net/", "http://tls-proxy.test:443"},
		{"https://intranet/", ""}, {"https://host.private.test/", ""}, {"https://10.10.0.1/", ""},
	} {
		u, _ := url.Parse(tt.address)
		got, err := windowsProxyRoutes(config, "<local>;*.private.test;10.0.0.0/8", u)
		if err != nil || len(got) != 1 || got[0] != tt.want {
			t.Fatalf("%s: %v, %v", tt.address, got, err)
		}
	}
}
