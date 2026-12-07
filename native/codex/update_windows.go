//go:build desktop && windows

package main

import (
	"golang.org/x/sys/windows"
)

func updateDialog(title, detail, action string) bool {
	text, _ := windows.UTF16PtrFromString(detail)
	caption, _ := windows.UTF16PtrFromString(title)
	flags := uint32(windows.MB_ICONINFORMATION | windows.MB_SETFOREGROUND)
	if action != "" {
		flags |= windows.MB_OKCANCEL
	}
	result, _ := windows.MessageBox(0, text, caption, flags)
	return result == 1 // IDOK
}

func launchInstaller(path string) error {
	file, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, nil, file, nil, nil, windows.SW_SHOWNORMAL)
}
