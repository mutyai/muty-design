//go:build desktop && windows

package main

import "golang.org/x/sys/windows"

var userUILanguage = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetUserDefaultUILanguage")

func systemLocale() string {
	language, _, _ := userUILanguage.Call()
	switch language & 0x3ff {
	case 0x04:
		return "zh"
	case 0x07:
		return "de"
	case 0x0a:
		return "es"
	case 0x0c:
		return "fr"
	case 0x11:
		return "ja"
	default:
		return "en"
	}
}
