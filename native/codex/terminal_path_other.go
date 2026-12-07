//go:build !darwin && !windows

package main

func userTerminalPath() string { return "" }
