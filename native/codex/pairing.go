package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)


type approval struct {
	State, Origin string
	Expires       time.Time
}
type pairings struct {
	apps            *appCatalog
	mu              sync.Mutex
	file            string
	tokens          map[string]string
	pending         map[string]approval
	settings        localSettings
	settingsKey     string
	settingsChanged func()
	settingsUntil   time.Time
}

func randomSecret() (string, error) {
	data := make([]byte, 32)
	if _, err := rand.Read(data); err != nil {
		return "", err
	}
	return hex.EncodeToString(data), nil
}
func loadPairings() (*pairings, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	dir = filepath.Join(dir, "Muty Design", "connector")
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	p := &pairings{file: filepath.Join(dir, "connections.json"), tokens: map[string]string{}, pending: map[string]approval{}}
	data, err := os.ReadFile(p.file)
	if err == nil {
		if err = json.Unmarshal(data, &p.tokens); err != nil {
			return nil, errors.New("Could not read saved Muty connections")
		}
	}
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	if p.tokens == nil {
		p.tokens = map[string]string{}
	}
	if err := p.loadSettings(); err != nil {
		return nil, err
	}
	return p, nil
}
func (p *pairings) save() error {
	return writeLocalJSON(p.file, p.tokens)
}

func writeLocalJSON(target string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(target), "connector-")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if err = file.Chmod(0600); err == nil {
		_, err = file.Write(data)
	}
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(file.Name(), target)
}
func (p *pairings) authenticated(header, origin string) bool {
	token, ok := strings.CutPrefix(header, "Bearer ")
	if !ok || len(token) != 64 {
		return false
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	for saved, site := range p.tokens {
		if site == origin && subtle.ConstantTimeCompare([]byte(saved), []byte(token)) == 1 {
			return true
		}
	}
	return false
}
func (p *pairings) revoke(header string) error {
	token := strings.TrimPrefix(header, "Bearer ")
	p.mu.Lock()
	defer p.mu.Unlock()
	old := p.tokens[token]
	delete(p.tokens, token)
	if err := p.save(); err != nil {
		p.tokens[token] = old
		return err
	}
	return nil
}

func (p *pairings) authorize(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	// Chrome serializes a navigation POST's Origin as null under no-referrer.
	// Keep same-origin form provenance while preventing cross-origin referrer leakage.
	w.Header().Set("Referrer-Policy", "same-origin")
	w.Header().Set("X-Frame-Options", "DENY")
	if r.Method == http.MethodGet {
		state, origin := r.URL.Query().Get("state"), r.URL.Query().Get("origin")
		name := p.appName(r.Context(), origin)
		if len(state) != 64 {
			authorizationError(w, r, 400, 14, 15)
			return
		}
		if _, err := hex.DecodeString(state); err != nil {
			authorizationError(w, r, 400, 14, 15)
			return
		}
		if name == "" {
			view := authorizationAppearance(r)
			view.Title = connectorText(view.Lang, "connector.website_not_allowed")
			view.Detail = connectorText(view.Lang, "connector.if_you_trust_this_website_add_its_domain")
			renderAuthorization(w, http.StatusBadRequest, view)
			return
		}
		csrf, err := randomSecret()
		if err != nil {
			authorizationError(w, r, 500, 18, 19)
			return
		}
		p.mu.Lock()
		for key, pending := range p.pending {
			if time.Now().After(pending.Expires) {
				delete(p.pending, key)
			}
		}
		if len(p.pending) >= 32 {
			p.mu.Unlock()
			authorizationError(w, r, 429, 20, 21)
			return
		}
		p.pending[csrf] = approval{State: state, Origin: origin, Expires: time.Now().Add(2 * time.Minute)}
		p.mu.Unlock()
		view := authorizationAppearance(r)
		view.setApplication(name, origin)
		view.Manual = p.isLocalSite(origin)
		view.Consent = true
		view.CSRF = csrf
		view.Title = view.Text[0]
		view.Detail = view.Text[1]
		renderAuthorization(w, 200, view)
		return
	}
	if r.Method != http.MethodPost || r.Header.Get("Origin") != "http://"+address {
		authorizationError(w, r, 403, 14, 15)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if r.ParseForm() != nil {
		authorizationError(w, r, 400, 14, 15)
		return
	}
	csrf := r.PostForm.Get("approval")
	p.mu.Lock()
	pending, ok := p.pending[csrf]
	if !ok || time.Now().After(pending.Expires) {
		p.mu.Unlock()
		authorizationError(w, r, 403, 16, 17)
		return
	}
	p.mu.Unlock()
	name := p.appName(r.Context(), pending.Origin)
	if name == "" {
		authorizationError(w, r, 403, 14, 15)
		return
	}
	p.mu.Lock()
	if p.pending[csrf] != pending || time.Now().After(pending.Expires) {
		p.mu.Unlock()
		authorizationError(w, r, 403, 16, 17)
		return
	}
	delete(p.pending, csrf)
	token, err := randomSecret()
	if err == nil {
		if len(p.tokens) >= 64 {
			err = errors.New("Too many connections; disconnect an older browser first")
		} else {
			p.tokens[token] = pending.Origin
			err = p.save()
		}
	}
	if err != nil {
		delete(p.tokens, token)
		p.mu.Unlock()
		authorizationError(w, r, 500, 18, 19)
		return
	}
	p.mu.Unlock()
	view := authorizationAppearance(r)
	view.setApplication(name, pending.Origin)
	view.Success = true
	view.State = pending.State
	view.Token = token
	view.Origin = pending.Origin
	view.Title = view.Text[11]
	view.Detail = view.Text[12]
	renderAuthorization(w, 200, view)
}

func openBrowser(target string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", target)
	case "windows":
		cmd = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", target)
	default:
		cmd = exec.Command("xdg-open", target)
	}
	_ = cmd.Run()
}
