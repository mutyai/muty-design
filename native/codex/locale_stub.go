//go:build !desktop || (!darwin && !windows)

package main

func systemLocale() string { return "" }
