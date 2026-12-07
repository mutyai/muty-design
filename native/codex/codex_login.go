package main

import (
	"context"
	"net/http"
	"os"
	"strings"
	"time"
)

func codexLoginStatus(ctx context.Context, item terminal, env []string) string {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	cmd := commandFor(ctx, item.Binary, item.SearchPath, "login", "status")
	cmd.Dir = os.TempDir()
	cmd.Env = codexEnvironment(withTerminalPath(env, item.SearchPath))
	var output limitedOutput
	cmd.Stdout, cmd.Stderr = &output, &output
	err := cmd.Run()
	text := strings.ToLower(output.String())
	if strings.Contains(text, "not logged in") {
		return "required"
	}
	if err == nil && strings.Contains(text, "logged in") {
		return "ready"
	}
	return "unknown"
}

func (c connector) startCodexLogin(w http.ResponseWriter, r *http.Request) {
	if !c.registry.loginMu.TryLock() {
		reply(w, http.StatusConflict, nil)
		return
	}
	item, found := c.registry.resolve("codex")
	if !found || codexLoginStatus(r.Context(), item, c.env) != "required" {
		c.registry.loginMu.Unlock()
		reply(w, http.StatusConflict, nil)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	env, closeProxy, err := terminalNetwork(ctx, codexEnvironment(withTerminalPath(c.env, item.SearchPath)), systemProxyRoutes)
	if err != nil {
		cancel()
		c.registry.loginMu.Unlock()
		reply(w, http.StatusBadGateway, nil)
		return
	}
	cmd := commandFor(ctx, item.Binary, item.SearchPath, "login")
	cmd.Dir, cmd.Env = os.TempDir(), env
	if err := cmd.Start(); err != nil {
		closeProxy()
		cancel()
		c.registry.loginMu.Unlock()
		reply(w, http.StatusBadGateway, nil)
		return
	}
	go func() {
		defer c.registry.loginMu.Unlock()
		defer cancel()
		defer closeProxy()
		_ = cmd.Wait()
	}()
	reply(w, http.StatusAccepted, map[string]bool{"started": true})
}
