package main

import (
	"bufio"
	"context"
	"crypto/subtle"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"

	"golang.org/x/net/proxy"
)

// Routes are in system preference order. An empty route means explicitly DIRECT.
type proxyRoutes func(*url.URL) ([]string, error)

func hasProxyEnv(env []string, key string) bool {
	for _, entry := range env {
		name, value, ok := strings.Cut(entry, "=")
		if ok && strings.EqualFold(name, key) && value != "" {
			return true
		}
	}
	return false
}

func terminalNetwork(ctx context.Context, env []string, discover func() proxyRoutes) ([]string, func(), error) {
	noop := func() {}
	httpSet, httpsSet := hasProxyEnv(env, "http_proxy"), hasProxyEnv(env, "https_proxy")
	if hasProxyEnv(env, "all_proxy") || (httpSet && httpsSet) {
		return env, noop, nil
	}
	routes := discover()
	if routes == nil {
		return env, noop, nil
	}

	// A single fixed upstream cannot express system exceptions or PAC rules.
	// Give only this child a short-lived, authenticated proxy that resolves each destination.
	secret, err := randomSecret()
	if err != nil {
		return nil, noop, err
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, noop, err
	}
	childCtx, cancel := context.WithCancel(ctx)
	srv, transport := routingProxy(childCtx, secret, routes)
	go func() { _ = srv.Serve(ln) }()
	closeServer := func() {
		_ = ln.Close()
		_ = srv.Close()
		transport.CloseIdleConnections()
	}
	stop := context.AfterFunc(childCtx, closeServer)
	cleanup := func() {
		if stop() {
			closeServer()
		}
		cancel()
	}
	local := (&url.URL{Scheme: "http", Host: ln.Addr().String(), User: url.UserPassword("muty", secret)}).String()
	result := append([]string{}, env...)
	if !httpSet {
		result = append(result, "http_proxy="+local, "HTTP_PROXY="+local)
	}
	if !httpsSet {
		result = append(result, "https_proxy="+local, "HTTPS_PROXY="+local)
	}
	if !hasProxyEnv(env, "no_proxy") {
		result = append(result, "no_proxy=localhost,127.0.0.1,::1", "NO_PROXY=localhost,127.0.0.1,::1")
	}
	return result, cleanup, nil
}

func destinationRoutes(routes proxyRoutes, u *url.URL) ([]string, error) {
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || net.ParseIP(host).IsLoopback() {
		return []string{""}, nil
	}
	choices, err := routes(u)
	if err != nil || len(choices) == 0 {
		return nil, errors.New("no system proxy route")
	}
	return choices, nil
}

func routingProxy(ctx context.Context, secret string, routes proxyRoutes) (*http.Server, *http.Transport) {
	auth := "Basic " + base64.StdEncoding.EncodeToString([]byte("muty:"+secret))
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = func(r *http.Request) (*url.URL, error) {
		choices, err := destinationRoutes(routes, r.URL)
		if err != nil {
			return nil, err
		}
		if choices[0] == "" {
			return nil, nil
		}
		return url.Parse(choices[0])
	}
	forward := &httputil.ReverseProxy{Rewrite: func(p *httputil.ProxyRequest) { p.Out.Header.Del("Proxy-Authorization") }, Transport: transport,
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) { http.Error(w, "System proxy unavailable", 502) }}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Proxy-Authorization")), []byte(auth)) != 1 {
			w.Header().Set("Proxy-Authenticate", `Basic realm="Muty Connector"`)
			w.WriteHeader(407)
			return
		}
		if r.Method != http.MethodConnect {
			if r.URL.Scheme != "http" || r.URL.Host == "" || r.URL.User != nil {
				w.WriteHeader(400)
				return
			}
			forward.ServeHTTP(w, r)
			return
		}
		if _, _, err := net.SplitHostPort(r.Host); err != nil {
			w.WriteHeader(400)
			return
		}
		choices, err := destinationRoutes(routes, &url.URL{Scheme: "https", Host: r.Host})
		if err != nil {
			w.WriteHeader(502)
			return
		}
		var upstream net.Conn
		for _, route := range choices {
			upstream, err = dialProxyTunnel(r.Context(), route, r.Host)
			if err == nil {
				break
			}
		}
		if err != nil {
			w.WriteHeader(502)
			return
		}
		defer upstream.Close()
		downstream, rw, err := http.NewResponseController(w).Hijack()
		if err != nil {
			return
		}
		defer downstream.Close()
		closeTunnel := context.AfterFunc(ctx, func() { downstream.Close(); upstream.Close() })
		defer closeTunnel()
		if _, err = rw.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil || rw.Flush() != nil {
			return
		}
		done := make(chan struct{})
		go func() {
			_, _ = io.Copy(upstream, rw.Reader)
			if writer, ok := upstream.(interface{ CloseWrite() error }); ok {
				_ = writer.CloseWrite()
			} else {
				upstream.Close()
			}
			close(done)
		}()
		_, _ = io.Copy(downstream, upstream)
		downstream.Close()
		<-done
	})
	return &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}, transport
}

type bufferedTunnel struct {
	net.Conn
	reader *bufio.Reader
}

func (t bufferedTunnel) Read(data []byte) (int, error) { return t.reader.Read(data) }

func dialProxyTunnel(ctx context.Context, route, destination string) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	if route == "" {
		return dialer.DialContext(ctx, "tcp", destination)
	}
	u, err := url.Parse(route)
	if err != nil {
		return nil, err
	}
	if u.Scheme == "socks5" || u.Scheme == "socks5h" {
		dialCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		d, err := proxy.FromURL(u, dialer)
		if err != nil {
			return nil, err
		}
		return d.(proxy.ContextDialer).DialContext(dialCtx, "tcp", destination)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return nil, errors.New("unsupported proxy scheme")
	}
	address := u.Host
	if u.Port() == "" {
		port := "80"
		if u.Scheme == "https" {
			port = "443"
		}
		address = net.JoinHostPort(u.Hostname(), port)
	}
	conn, err := dialer.DialContext(ctx, "tcp", address)
	if err != nil {
		return nil, err
	}
	if u.Scheme == "https" {
		conn = tls.Client(conn, &tls.Config{ServerName: u.Hostname(), MinVersion: tls.VersionTLS12})
	}
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	conn.SetDeadline(time.Now().Add(15 * time.Second))
	req := &http.Request{Method: http.MethodConnect, URL: &url.URL{Opaque: destination}, Host: destination, Header: make(http.Header)}
	if u.User != nil {
		password, _ := u.User.Password()
		req.Header.Set("Proxy-Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(u.User.Username()+":"+password)))
	}
	reader := bufio.NewReader(conn)
	if err = req.Write(conn); err == nil {
		var res *http.Response
		res, err = http.ReadResponse(reader, req)
		if err == nil && res.StatusCode/100 != 2 {
			err = errors.New("system proxy rejected tunnel")
		}
	}
	if err != nil {
		conn.Close()
		return nil, err
	}
	conn.SetDeadline(time.Time{})
	if reader.Buffered() > 0 {
		return bufferedTunnel{conn, reader}, nil
	}
	return conn, nil
}
