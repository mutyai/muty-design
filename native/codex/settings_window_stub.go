//go:build !desktop || (!darwin && !windows)

package main

func showSettings(url string) { openBrowser(url) }
