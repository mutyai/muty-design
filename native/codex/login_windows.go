//go:build desktop && windows

package main

// The Windows installer registers the current user's startup preference.
func setupLoginItem() {}

func openLoginStartupSettings() { openBrowser("ms-settings:startupapps") }
