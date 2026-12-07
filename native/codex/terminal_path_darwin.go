package main

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"time"
)

func userTerminalPath() string {
	shell := os.Getenv("SHELL")
	if !filepath.IsAbs(shell) {
		shell = "/bin/zsh"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	// Interactive login mode also reads .zshrc, where CLI installers often add PATH.
	// NUL framing ignores banners and avoids importing unrelated shell variables.
	cmd := ownedCommand(ctx, shell, "-ilc", `printf '\0%s\0' "$PATH"`)
	cmd.Dir, _ = os.UserHomeDir()
	var out limitedOutput
	cmd.Stdout = &out
	if cmd.Run() != nil {
		return ""
	}
	fields := bytes.Split(out.Bytes(), []byte{0})
	if len(fields) != 3 {
		return ""
	}
	return string(fields[1])
}
