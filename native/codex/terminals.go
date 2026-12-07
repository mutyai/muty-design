package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

type terminal struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Version         string `json:"version"`
	Search          bool   `json:"search"`
	ImageInput      bool   `json:"imageInput"`
	ImageGeneration bool   `json:"imageGeneration"`
	Login           string `json:"login,omitempty"`
	SearchPath      string `json:"-"`
	Binary          string `json:"-"`
}
type terminalSpec struct {
	ID, Name       string
	Commands, Help []string
	Marker         string
	Search         bool
}

var terminalSpecs = []terminalSpec{
	{"codex", "Codex", []string{"codex"}, []string{"exec", "--help"}, "--sandbox", true},
	{"claude", "Claude Code", []string{"claude"}, []string{"--help"}, "--output-format", true},
	{"gemini", "Gemini CLI", []string{"gemini"}, []string{"--help"}, "--output-format", true},
	{"cursor", "Cursor Agent", []string{"cursor-agent", "agent"}, []string{"--help"}, "--output-format", true},
	{"opencode", "OpenCode", []string{"opencode"}, []string{"run", "--help"}, "--format", true},
	{"qwen", "Qwen Code", []string{"qwen"}, []string{"--help"}, "--output-format", true},
	{"copilot", "GitHub Copilot CLI", []string{"copilot"}, []string{"--help"}, "--output-format", true},
	{"pi", "Pi", []string{"pi"}, []string{"--help"}, "--no-tools", false},
	{"codebuddy", "WorkBuddy Code", []string{"codebuddy", "cbc"}, []string{"--help"}, "--strict-mcp-config", false},
	{"dsh", "DeepSeek Harness", []string{"dsh"}, []string{"headless", "--help"}, "--approval-policy", false},
	{"droid", "Droid", []string{"droid"}, []string{"exec", "--help"}, "--output-format", true},
}

type terminalRegistry struct {
	mu      sync.Mutex
	loginMu sync.Mutex
	result  terminalDiscovery
	checked time.Time
}

type terminalDiscovery struct {
	Terminals   []terminal
	CodexStatus string
}

func terminalDirectories() []string {
	shellDirs, processDirs := filepath.SplitList(userTerminalPath()), filepath.SplitList(os.Getenv("PATH"))
	result := append(shellDirs, processDirs...)
	if runtime.GOOS == "windows" {
		result = append(processDirs, shellDirs...)
	}
	home, _ := os.UserHomeDir()
	if home != "" {
		for _, rel := range []string{".local/bin", ".local/share/deepseek-harness-cli/launcher", ".codebuddy/bin", ".cursor/bin", ".cursor-agent/bin", ".bun/bin", ".volta/bin", ".npm-global/bin", ".opencode/bin"} {
			result = append(result, filepath.Join(home, filepath.FromSlash(rel)))
		}
		for _, pattern := range []string{".nvm/versions/node/*/bin", ".local/share/fnm/node-versions/*/installation/bin", ".cursor-agent/versions/*"} {
			found, _ := filepath.Glob(filepath.Join(home, filepath.FromSlash(pattern)))
			result = append(result, found...)
		}
	}
	result = append(result, "/opt/homebrew/bin", "/usr/local/bin")
	if value := os.Getenv("APPDATA"); filepath.IsAbs(value) {
		result = append(result, filepath.Join(value, "npm"))
	}
	if value := os.Getenv("LOCALAPPDATA"); filepath.IsAbs(value) {
		result = append(result, filepath.Join(value, "Programs", "OpenAI", "Codex", "bin"))
	}
	seen := map[string]bool{}
	dirs := result[:0]
	for _, dir := range result {
		if !filepath.IsAbs(dir) {
			continue
		}
		dir = filepath.Clean(dir)
		key := dir
		if runtime.GOOS == "windows" {
			key = strings.ToLower(dir)
		}
		if !seen[key] {
			seen[key] = true
			dirs = append(dirs, dir)
		}
	}
	return dirs
}
func terminalCandidates(commands, dirs []string) []string {
	var candidates []string
	for _, name := range commands {
		for _, dir := range dirs {
			if !filepath.IsAbs(dir) {
				continue
			}
			names := []string{name}
			if runtime.GOOS == "windows" {
				names = []string{name + ".exe", name + ".cmd"}
			}
			for _, file := range names {
				if found, err := exec.LookPath(filepath.Join(dir, file)); err == nil {
					candidates = append(candidates, found)
				}
			}
		}
	}
	return candidates
}

// Resolve npm shims to Node and the package's declared CLI entry point.
// No command shell interprets prompts, model names, or arguments.
func commandFor(ctx context.Context, binary, searchPath string, args ...string) *exec.Cmd {
	if runtime.GOOS == "windows" && strings.EqualFold(filepath.Ext(binary), ".cmd") {
		packages := map[string]string{"codex": "@openai/codex", "claude": "@anthropic-ai/claude-code", "gemini": "@google/gemini-cli", "qwen": "@qwen-code/qwen-code", "opencode": "opencode-ai", "copilot": "@github/copilot"}
		name := strings.TrimSuffix(filepath.Base(binary), filepath.Ext(binary))
		packages["pi"] = "@earendil-works/pi-coding-agent"
		packages["codebuddy"] = "@tencent-ai/codebuddy-code"
		packages["cbc"] = packages["codebuddy"]
		packages["dsh"] = "@deepseek-ai/dsh"
		pkg := packages[name]
		if pkg != "" {
			for _, base := range []string{filepath.Dir(binary), filepath.Dir(filepath.Dir(binary))} {
				root := filepath.Join(base, "node_modules", filepath.FromSlash(pkg))
				data, err := os.ReadFile(filepath.Join(root, "package.json"))
				if err != nil {
					continue
				}
				var meta struct{ Bin json.RawMessage }
				if json.Unmarshal(data, &meta) != nil {
					continue
				}
				var entry string
				if json.Unmarshal(meta.Bin, &entry) != nil {
					var bins map[string]string
					if json.Unmarshal(meta.Bin, &bins) == nil {
						entry = bins[name]
					}
				}
				if entry == "" {
					continue
				}
				script := filepath.Join(root, filepath.FromSlash(entry))
				rel, err := filepath.Rel(root, script)
				if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
					continue
				}
				node, _ := exec.LookPath(filepath.Join(filepath.Dir(binary), "node.exe"))
				if node == "" {
					for _, dir := range filepath.SplitList(searchPath) {
						node, _ = exec.LookPath(filepath.Join(dir, "node.exe"))
						if node != "" {
							break
						}
					}
				}
				if node != "" {
					return ownedCommand(ctx, node, append([]string{script}, args...)...)
				}
			}
		}
		// Starting a .cmd as a native executable fails safely if its package is unavailable.
	}
	return ownedCommand(ctx, binary, args...)
}
func (r *terminalRegistry) discover() terminalDiscovery {
	r.mu.Lock()
	defer r.mu.Unlock()
	if time.Since(r.checked) >= 3*time.Second {
		r.result = scanTerminals()
		r.checked = time.Now()
	}
	return terminalDiscovery{Terminals: append([]terminal{}, r.result.Terminals...), CodexStatus: r.result.CodexStatus}
}

func scanTerminals() terminalDiscovery {
	dirs := terminalDirectories()
	searchPath := strings.Join(dirs, string(os.PathListSeparator))
	entries := make([]*terminal, len(terminalSpecs))
	codexStatus := "missing"
	var wg sync.WaitGroup
	for index, spec := range terminalSpecs {
		wg.Add(1)
		go func(i int, s terminalSpec) {
			defer wg.Done()
			candidates := terminalCandidates(s.Commands, dirs)
			if s.ID == "codex" {
				candidates = append(candidates, codexCandidates(dirs)...)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			binary := compatibleTerminal(ctx, candidates, s, searchPath)
			if binary == "" && s.ID == "codex" && runtime.GOOS == "windows" {
				bundled := windowsBundledCodex(ctx)
				binary = compatibleTerminal(ctx, bundled, s, searchPath)
				candidates = append(candidates, bundled...)
			}
			if binary == "" {
				if s.ID == "codex" && len(candidates) != 0 {
					codexStatus = "incompatible"
				}
				return
			}
			if s.ID == "codex" {
				codexStatus = "available"
			}
			versionCtx, done := context.WithTimeout(context.Background(), 3*time.Second)
			defer done()
			versionCmd := commandFor(versionCtx, binary, searchPath, "--version")
			versionCmd.Env = withTerminalPath(os.Environ(), searchPath)
			versionCmd.Dir = os.TempDir()
			var version limitedOutput
			versionCmd.Stdout = &version
			versionCmd.Stderr = &version
			_ = versionCmd.Run()
			v := strings.TrimSpace(version.String())
			if len(v) > 120 {
				v = v[:120]
			}
			entries[i] = &terminal{ID: s.ID, Name: s.Name, Version: v, Search: s.Search, ImageInput: s.ID == "codex", ImageGeneration: s.ID == "codex", Binary: binary, SearchPath: searchPath}
		}(index, spec)
	}
	wg.Wait()
	result := terminalDiscovery{CodexStatus: codexStatus}
	for _, entry := range entries {
		if entry != nil {
			result.Terminals = append(result.Terminals, *entry)
		}
	}
	return result
}

func compatibleTerminal(ctx context.Context, candidates []string, spec terminalSpec, searchPath string) string {
	seen := make(map[string]bool)
	for _, binary := range candidates {
		if seen[binary] || ctx.Err() != nil {
			continue
		}
		seen[binary] = true
		probe, done := context.WithTimeout(ctx, 9*time.Second)
		cmd := commandFor(probe, binary, searchPath, spec.Help...)
		cmd.Env = withTerminalPath(os.Environ(), searchPath)
		cmd.Dir = os.TempDir()
		var output limitedOutput
		cmd.Stdout, cmd.Stderr = &output, &output
		err := cmd.Run()
		done()
		if err == nil && strings.Contains(output.String(), spec.Marker) &&
			(spec.ID != "cursor" || strings.Contains(strings.ToLower(output.String()), "cursor")) {
			return binary
		}
	}
	return ""
}
func (r *terminalRegistry) resolve(id string) (terminal, bool) {
	if id == "" || id == "Codex" {
		id = "codex"
	}
	r.mu.Lock()
	entries := append([]terminal{}, r.result.Terminals...)
	initialized := !r.checked.IsZero()
	r.mu.Unlock()
	if !initialized {
		entries = r.discover().Terminals
	}
	for _, entry := range entries {
		if entry.ID == id {
			return entry, true
		}
	}
	return terminal{}, false
}

type limitedOutput struct{ bytes.Buffer }

func (b *limitedOutput) Write(data []byte) (int, error) {
	if b.Len()+len(data) > 8<<20 {
		return 0, errors.New("terminal response exceeds limit")
	}
	return b.Buffer.Write(data)
}
func terminalInvocation(id string, search bool, dir string) ([]string, []string, error) {
	task := "Read the full request from stdin and return only its requested final output."
	switch id {
	case "pi":
		return []string{"--print", "--mode", "text", "--no-session", "--no-tools", "--no-extensions"}, nil, nil
	case "dsh":
		return []string{"headless", "--permission-mode", "read-only", "--approval-policy", "never", "-"}, nil, nil
	case "codebuddy":
		return []string{"--print", task, "--output-format", "json", "--permission-mode", "plan", "--strict-mcp-config", "--mcp-config", `{"mcpServers":{}}`}, nil, nil
	case "claude":
		tools := ""
		if search {
			tools = "WebSearch,WebFetch"
		}
		return []string{"--print", "--output-format", "json", "--no-session-persistence", "--permission-mode", "dontAsk", "--tools", tools, "--allowedTools", tools, "--strict-mcp-config", "--mcp-config", "{}"}, nil, nil
	case "gemini", "qwen":
		// Project settings restrict these agents to web tools for this content task.
		configDir := filepath.Join(dir, "."+id)
		if err := os.MkdirAll(configDir, 0700); err != nil {
			return nil, nil, err
		}
		// A non-empty core allowlist is required; an empty list means unrestricted.
		tools := []string{"__muty_no_tools__"}
		if search {
			if id == "gemini" {
				tools = []string{"google_web_search", "web_fetch"}
			} else {
				tools = []string{"web_search", "web_fetch"}
			}
		}
		settings := map[string]any{"tools": map[string]any{"core": tools, "allowed": tools, "disabled": []string{"agent", "task", "tool_search", "tool_call", "skill", "computer_use", "browser_use"}}, "mcpServers": map[string]any{}, "mcp": map[string]any{"allowed": []string{"__muty_none__"}}, "hooks": map[string]any{"enabled": false}}
		data, _ := json.Marshal(settings)
		if err := os.WriteFile(filepath.Join(configDir, "settings.json"), data, 0600); err != nil {
			return nil, nil, err
		}
		envName := "GEMINI_CLI_SYSTEM_SETTINGS_PATH"
		args := []string{"--prompt", task, "--output-format", "json"}
		if id == "qwen" {
			envName = "QWEN_CODE_SYSTEM_SETTINGS_PATH"
			args = append(args, "--core-tools", strings.Join(tools, ","))
		}
		return args, []string{envName + "=" + filepath.Join(configDir, "settings.json")}, nil
	case "cursor":
		return []string{"--print", "--mode", "ask", "--sandbox", "enabled", "--output-format", "json"}, nil, nil
	case "opencode":
		permissions := map[string]string{"*": "deny"}
		if search {
			permissions["webfetch"] = "allow"
			permissions["websearch"] = "allow"
		}
		config, _ := json.Marshal(map[string]any{"permission": permissions, "mcp": map[string]any{}})
		return []string{"run", "--format", "json"}, []string{"OPENCODE_CONFIG_CONTENT=" + string(config), "OPENCODE_PERMISSION=" + string(mustJSON(permissions)), "OPENCODE_DISABLE_PROJECT_CONFIG=true", "PWD=" + dir}, nil
	case "copilot":
		args := []string{"--output-format", "json", "--no-ask-user", "--deny-tool", "shell", "--deny-tool", "write"}
		if search {
			args = append(args, "--available-tools", "web_fetch,web_search", "--allow-tool", "web_fetch", "--allow-tool", "web_search")
		} else {
			args = append(args, "--available-tools", "")
		}
		return args, nil, nil
	case "droid":
		tools := ""
		if search {
			tools = "WebSearch,FetchUrl"
		}
		return []string{"exec", "--output-format", "stream-json", "--only-tools", tools}, nil, nil
	}
	return nil, nil, errors.New("unsupported terminal")
}
func mustJSON(value any) []byte { data, _ := json.Marshal(value); return data }

var errTerminalCredentialMissing = errors.New("terminal credential missing")
var dshMissingCredential = regexp.MustCompile(`\bMISSING_CREDENTIAL\b`)

func executeTerminal(ctx context.Context, backend terminal, prompt string, search bool, dir string, env []string) (string, error) {
	args, extra, err := terminalInvocation(backend.ID, search, dir)
	if err != nil {
		return "", err
	}
	cmd := commandFor(ctx, backend.Binary, backend.SearchPath, args...)
	cmd.Dir, cmd.Env, cmd.Stdin = dir, append(withTerminalPath(env, backend.SearchPath), extra...), strings.NewReader(prompt)
	var output limitedOutput
	cmd.Stdout = &output
	var diagnostics limitedOutput
	if backend.ID == "dsh" {
		cmd.Stderr = &diagnostics
	}
	if err = cmd.Run(); err != nil {
		var exitErr *exec.ExitError
		if backend.ID == "dsh" && errors.As(err, &exitErr) && dshMissingCredential.Match(diagnostics.Bytes()) {
			return "", errTerminalCredentialMissing
		}
		return "", err
	}
	return terminalAnswer(backend.ID, output.Bytes())
}
func terminalAnswer(id string, data []byte) (string, error) {
	if id == "pi" || id == "dsh" {
		answer := strings.TrimSpace(string(data))
		if answer == "" {
			return "", io.ErrUnexpectedEOF
		}
		return answer, nil
	}
	// The one-shot JSON protocols carry a final result, never the tool transcript.
	var whole map[string]json.RawMessage
	if json.Unmarshal(data, &whole) == nil {
		return answerObject(whole)
	}
	var events []map[string]json.RawMessage
	if json.Unmarshal(data, &events) == nil && len(events) > 0 {
		for _, event := range events {
			var kind string
			_ = json.Unmarshal(event["type"], &kind)
			if kind == "result" {
				return answerObject(event)
			}
		}
		return "", io.ErrUnexpectedEOF
	}
	scanner := bufio.NewScanner(bytes.NewReader(data))
	scanner.Buffer(make([]byte, 4096), 8<<20)
	var answer strings.Builder
	completed := false
	for scanner.Scan() {
		var event struct {
			Type              string
			Result, FinalText string
			IsError           bool `json:"is_error"`
			ExitCode          int
			Part              struct{ Text string }
			Data              struct{ Content string }
		}
		if json.Unmarshal(scanner.Bytes(), &event) != nil {
			return "", errors.New("invalid terminal output")
		}
		if event.Type == "error" || event.Type == "session.error" || event.IsError || event.ExitCode != 0 {
			return "", errors.New("terminal reported an error")
		}
		switch event.Type {
		case "text":
			if id == "opencode" {
				answer.WriteString(event.Part.Text)
			}
		case "assistant.message":
			if id == "copilot" {
				answer.Reset()
				answer.WriteString(event.Data.Content)
			}
		case "step_finish":
			if id == "opencode" {
				completed = true
			}
		case "completion":
			if id == "droid" {
				answer.Reset()
				answer.WriteString(event.FinalText)
				completed = true
			}
		case "result":
			if event.Result != "" {
				answer.Reset()
				answer.WriteString(event.Result)
			}
			completed = true
		}
	}
	if scanner.Err() != nil {
		return "", scanner.Err()
	}
	if !completed || strings.TrimSpace(answer.String()) == "" {
		return "", io.ErrUnexpectedEOF
	}
	return strings.TrimSpace(answer.String()), nil
}
func answerObject(value map[string]json.RawMessage) (string, error) {
	var bad bool
	var exit int
	var subtype string
	_ = json.Unmarshal(value["exitCode"], &exit)
	_ = json.Unmarshal(value["subtype"], &subtype)
	_ = json.Unmarshal(value["is_error"], &bad)
	if exit != 0 || strings.HasPrefix(subtype, "error") {
		bad = true
	}
	if bad || (len(value["error"]) > 0 && string(value["error"]) != "null") {
		return "", errors.New("terminal reported an error")
	}
	for _, key := range []string{"result", "response"} {
		var text string
		if json.Unmarshal(value[key], &text) == nil && strings.TrimSpace(text) != "" {
			return text, nil
		}
	}
	return "", errors.New("terminal returned no final result")
}

func withTerminalPath(env []string, path string) []string {
	result := make([]string, 0, len(env)+1)
	for _, kv := range env {
		key, _, _ := strings.Cut(kv, "=")
		if path != "" && strings.EqualFold(key, "PATH") {
			continue
		}
		result = append(result, kv)
	}
	if path != "" {
		result = append(result, "PATH="+path)
	}
	return result
}
