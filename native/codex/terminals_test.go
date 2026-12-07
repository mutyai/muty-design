package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestBundledCodexFallback(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("macOS app bundle")
	}
	home := t.TempDir()
	embedded := filepath.Join(home, "Applications", "ChatGPT.app", "Contents", "Resources", "codex-cli", "CodexCLI.app", "Contents", "MacOS", "codex")
	if err := os.MkdirAll(filepath.Dir(embedded), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(embedded, []byte("#!/bin/sh\nprintf '%s\\n' '--sandbox'\n"), 0700); err != nil {
		t.Fatal(err)
	}
	var found bool
	for _, candidate := range bundledCodexCandidates(home) {
		found = found || candidate == embedded
	}
	if !found {
		t.Fatal("could not discover the desktop app's bundled Codex")
	}
	broken := filepath.Join(home, "codex")
	if err := os.WriteFile(broken, []byte("#!/bin/sh\nexit 1\n"), 0700); err != nil {
		t.Fatal(err)
	}
	if got := compatibleTerminal(context.Background(), []string{broken, embedded}, terminalSpecs[0], os.Getenv("PATH")); got != embedded {
		t.Fatalf("could not fall back to bundled Codex: %q", got)
	}
}

func TestCodexLoginStatus(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell fixture")
	}
	for _, test := range []struct{ output, exit, want string }{
		{"Logged in using ChatGPT", "0", "ready"},
		{"Not logged in", "1", "required"},
		{"Unexpected storage error", "1", "unknown"},
	} {
		binary := filepath.Join(t.TempDir(), "codex")
		script := "#!/bin/sh\necho '" + test.output + "' >&2\nexit " + test.exit + "\n"
		if err := os.WriteFile(binary, []byte(script), 0700); err != nil {
			t.Fatal(err)
		}
		if got := codexLoginStatus(context.Background(), terminal{Binary: binary}, nil); got != test.want {
			t.Fatalf("login status = %q, want %q", got, test.want)
		}
	}
}

func TestCodexEnvironment(t *testing.T) {
	got := codexEnvironment([]string{"OPENAI_API_KEY=secret", "codex_api_key=other", "ANTHROPIC_API_KEY=retained", "PATH=/bin"})
	if strings.Join(got, ",") != "ANTHROPIC_API_KEY=retained,PATH=/bin" {
		t.Fatal("Codex inherited a separate API credential or lost unrelated settings")
	}
}

func TestTerminalResponses(t *testing.T) {
	tests := []struct{ id, data, want string }{
		{"claude", `{"type":"result","result":"done"}`, "done"},
		{"gemini", `{"response":"done","stats":{}}`, "done"},
		{"qwen", `[{"type":"system"},{"type":"result","result":"done"}]`, "done"},
		{"cursor", `{"result":"done"}`, "done"},
		{"droid", "{\"type\":\"init\"}\n{\"type\":\"completion\",\"finalText\":\"done\"}", "done"},
		{"claude", `{"is_error":true,"result":"false success"}`, ""},
		{"qwen", `[{"type":"result","subtype":"error_max_turns","result":"partial"}]`, ""},
		{"copilot", "{\"type\":\"assistant.message\",\"data\":{\"content\":\"partial\"}}\n{\"type\":\"result\",\"exitCode\":1}", ""},
		{"opencode", `{"type":"text","part":{"text":"incomplete"}}`, ""},
	}
	for _, tt := range tests {
		t.Run(tt.id+tt.want, func(t *testing.T) {
			got, err := terminalAnswer(tt.id, []byte(tt.data))
			if tt.want == "" {
				if err == nil {
					t.Fatal("accepted failed/incomplete result")
				}
			} else if err != nil || got != tt.want {
				t.Fatalf("got %q %v", got, err)
			}
		})
	}
}
func TestAuthorizationRequiresLocalConsent(t *testing.T) {
	p := &pairings{file: filepath.Join(t.TempDir(), "connections.json"), tokens: map[string]string{}, pending: map[string]approval{}}
	c := connector{pairs: p, registry: &terminalRegistry{}}
	req := func(method, url, origin, host, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, url, strings.NewReader(body))
		r.Host = host
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		w := httptest.NewRecorder()
		c.ServeHTTP(w, r)
		return w
	}
	state := strings.Repeat("a", 64)
	if req("POST", "/codex-login", appOrigin, address, "{}").Code != 403 {
		t.Fatal("the connector launched sign-in without pairing")
	}
	for _, host := range []string{"evil.example", "localhost:49321"} {
		if req("GET", "/authorize?state="+state+"&origin="+appOrigin, "", host, "").Code != 403 {
			t.Fatal("accepted foreign host")
		}
	}
	page := req("GET", "/authorize?state="+state+"&origin="+appOrigin, "", address, "")
	if page.Code != 200 {
		t.Fatal("missing approval page")
	}
	if page.Header().Get("Referrer-Policy") != "same-origin" {
		t.Fatal("browser navigation POST would lose its local Origin")
	}
	var csrf string
	for key := range p.pending {
		csrf = key
	}
	if len(p.tokens) != 0 {
		t.Fatal("GET granted access")
	}
	for _, origin := range []string{appOrigin, "null", "", "http://localhost:49321"} {
		blocked := req("POST", "/authorize", origin, address, "approval="+csrf)
		if blocked.Code != http.StatusForbidden || !strings.Contains(blocked.Body.String(), "data-return") {
			t.Fatal("cross-origin approved or missing recoverable error page")
		}
	}
	if req("POST", "/authorize", "http://"+address, address, "approval="+csrf).Code != 200 {
		t.Fatal("local consent failed")
	}
	var token string
	for key := range p.tokens {
		token = key
	}
	if !p.authenticated("Bearer "+token, appOrigin) || p.authenticated("Bearer "+token, "https://legacy-origin.invalid") {
		t.Fatal("incorrect origin binding")
	}
	if req("POST", "/authorize", "http://"+address, address, "approval="+csrf).Code != 403 {
		t.Fatal("approval replayed")
	}
}

func TestAuthorizationAppearance(t *testing.T) {
	for _, lang := range []string{"zh", "en", "de", "es", "fr", "ja"} {
		for _, theme := range []string{"light", "dark"} {
			r := httptest.NewRequest("GET", "/authorize?lang="+lang+"&theme="+theme+"&accent=teal", nil)
			view := authorizationAppearance(r)
			view.Consent = true
			view.CSRF = strings.Repeat("a", 64)
			view.Title = view.Text[0]
			view.Detail = view.Text[1]
			w := httptest.NewRecorder()
			renderAuthorization(w, 200, view)
			if w.Code != 200 || !strings.Contains(w.Body.String(), `lang="`+lang+`"`) || strings.Contains(w.Body.String(), "ZgotmplZ") {
				t.Fatalf("invalid authorization page for %s %s", lang, theme)
			}
			if !strings.Contains(w.Header().Get("Content-Security-Policy"), "script-src 'nonce-") {
				t.Fatal("missing script policy")
			}
		}
	}
	r := httptest.NewRequest("GET", "/authorize?lang=unknown&theme=invalid&accent=invalid", nil)
	view := authorizationAppearance(r)
	if view.Lang != "en" || view.Theme != "light" || view.Accent != "#d32b59" {
		t.Fatal("unvalidated appearance parameters")
	}
}

func TestMacShellPathUsedForDetectionAndGeneration(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("macOS interactive login shell")
	}
	home := t.TempDir()
	bad := filepath.Join(home, "old bin")
	good := filepath.Join(home, "custom bin")
	for _, dir := range []string{bad, good} {
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	write := func(path, content string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(content), 0700); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(home, ".zshrc"), "export PATH=\"$HOME/old bin:$HOME/custom bin:$PATH\"\n")
	write(filepath.Join(bad, "dsh"), "#!/bin/sh\nexit 1\n")
	write(filepath.Join(good, "muty-helper"), "#!/bin/sh\necho verified\n")
	write(filepath.Join(good, "dsh"), "#!/bin/sh\ncase \"$2\" in --help) echo --approval-policy;; *) exec muty-helper;; esac\n")
	t.Setenv("HOME", home)
	t.Setenv("ZDOTDIR", home)
	t.Setenv("SHELL", "/bin/zsh")
	t.Setenv("PATH", "/usr/bin:/bin")
	dirs := terminalDirectories()
	path := strings.Join(dirs, ":")
	var spec terminalSpec
	for _, s := range terminalSpecs {
		if s.ID == "dsh" {
			spec = s
		}
	}
	binary := compatibleTerminal(context.Background(), terminalCandidates(spec.Commands, dirs), spec, path)
	if binary != filepath.Join(good, "dsh") {
		t.Fatalf("selected %q", binary)
	}
	result, err := executeTerminal(context.Background(), terminal{ID: "dsh", Binary: binary, SearchPath: path}, "test", false, home, []string{"PATH=/bin"})
	if err != nil || result != "verified" {
		t.Fatalf("result %q, error %v", result, err)
	}
}
