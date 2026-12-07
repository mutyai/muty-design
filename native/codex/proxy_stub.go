//go:build (!darwin && !windows) || (darwin && !cgo)

package main

func systemProxyRoutes() proxyRoutes { return nil }
